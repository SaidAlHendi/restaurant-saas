import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Express } from 'express';

import {
  CATALOG_UPDATED_EVENT,
  DEFAULT_DISPLAY_ITEM_STEP,
  DEFAULT_DISPLAY_TOTAL_STEP,
  defaultDisplaySteps,
  isDefaultMenuTheme,
  MENU_LOOK_FEATURE,
  type CatalogRealtimePayload,
  type MoneyDisplay,
  type OrgLocaleCode,
  type PatchOrgSettingsBody,
} from '@app/shared';

import { MENU_CACHE_PURGER, type MenuCachePurger } from '../../core/cache/menu-cache-purger';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../core/errors/app-errors';
import { CLOCK, type Clock } from '../../core/clock/clock.tokens';
import { DRIZZLE, type DrizzleDb } from '../../core/db/db.module';
import type { organizations } from '../../core/db/schema/tenancy';
import { EntitlementsService } from '../billing/entitlements.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import type { DrizzleTx } from '../../core/db/with-org';
import { withOrg } from '../../core/db/with-org';
import type { RequestContext } from '../../core/context/request-context';
import type { ObjectStorage } from '../../core/storage/object-storage';
import { OBJECT_STORAGE } from '../../core/storage/storage.tokens';
import {
  coverUrlsFromKey,
  logoUrlFromKey,
  menuThemeFromRow,
} from '../public-menu/public-menu.mapper';
import { purgeMenuCacheNow, scheduleMenuCachePurge } from '../public-menu/public-menu-cache.util';

import { OrgLogoService } from './org-logo.service';
import { TenancyRepository } from './tenancy.repository';

export type OrgCatalogSettings = {
  defaultLocale: string;
  locales: string[];
  defaultCurrency: string;
  /** Display currency in force right now, or null when amounts are shown in `defaultCurrency`. */
  display: MoneyDisplay | null;
};

type OrgRow = typeof organizations.$inferSelect;

/** The org's current display currency settings, or null when no conversion applies. */
export function moneyDisplayForOrg(
  org: Pick<
    OrgRow,
    'defaultCurrency' | 'displayCurrency' | 'exchangeRate' | 'displayItemStep' | 'displayTotalStep'
  >,
): MoneyDisplay | null {
  if (
    org.displayCurrency === null ||
    org.exchangeRate === null ||
    org.displayCurrency === org.defaultCurrency
  ) {
    return null;
  }
  return {
    currency: org.displayCurrency,
    rate: org.exchangeRate,
    itemStep: org.displayItemStep,
    totalStep: org.displayTotalStep,
  };
}

@Injectable()
export class OrgSettingsService {
  private readonly logger = new Logger(OrgSettingsService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDb,
    private readonly tenancyRepo: TenancyRepository,
    private readonly logos: OrgLogoService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(MENU_CACHE_PURGER) private readonly menuCachePurger: MenuCachePurger,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async getCatalogSettings(tx: DrizzleTx, orgId: string): Promise<OrgCatalogSettings> {
    const org = await this.tenancyRepo.findOrganizationById(tx, orgId);
    if (!org) {
      throw new NotFoundError();
    }
    return {
      defaultLocale: org.defaultLocale,
      locales: org.locales,
      defaultCurrency: org.defaultCurrency,
      display: moneyDisplayForOrg(org),
    };
  }

  getSettings(ctx: RequestContext) {
    return withOrg(this.db, ctx.orgId, async (tx) => this.mapOrgSettings(tx, ctx.orgId));
  }

  /** Plans without `menu.branding` keep the default look; saved looks are kept but not shown. */
  private async assertMenuLookAllowed(orgId: string): Promise<void> {
    if (await this.entitlements.can(orgId, MENU_LOOK_FEATURE)) {
      return;
    }
    throw new ForbiddenError(
      'The menu look is not part of your plan',
      { feature: MENU_LOOK_FEATURE },
      'MENU_THEME_NOT_IN_PLAN',
    );
  }

  async patchSettings(ctx: RequestContext, body: PatchOrgSettingsBody) {
    // Saving the default look is always fine, so a Free owner can still reset to it. Note this
    // overwrites a look saved on an earlier plan; the dashboard form is read-only without the plan.
    if (body.menuTheme !== undefined && !isDefaultMenuTheme(body.menuTheme)) {
      await this.assertMenuLookAllowed(ctx.orgId);
    }
    const result = await withOrg(this.db, ctx.orgId, async (tx) => {
      const org = await this.tenancyRepo.findOrganizationById(tx, ctx.orgId);
      if (!org) {
        throw new NotFoundError();
      }

      const nextLocales = body.locales ?? (org.locales as OrgLocaleCode[]);
      const nextDefaultLocale = body.defaultLocale ?? org.defaultLocale;

      if (!nextLocales.includes(nextDefaultLocale as OrgLocaleCode)) {
        throw new ValidationError(
          'defaultLocale must be included in locales',
          {},
          'VALIDATION_ERROR',
        );
      }

      const baseChanged =
        body.defaultCurrency !== undefined && body.defaultCurrency !== org.defaultCurrency;
      if (baseChanged && (await this.tenancyRepo.orgHasOrders(tx, ctx.orgId))) {
        throw new ConflictError(
          'The base currency cannot be changed once the restaurant has orders',
          {},
          'BASE_CURRENCY_LOCKED',
        );
      }
      // A rate belongs to one currency pair, so a new base currency drops the saved display currency.
      const pricedOrg: OrgRow = baseChanged
        ? {
            ...org,
            defaultCurrency: body.defaultCurrency ?? org.defaultCurrency,
            displayCurrency: null,
            exchangeRate: null,
          }
        : org;
      const currencyPatch =
        baseChanged && !displayCurrencyTouched(body)
          ? DISPLAY_CURRENCY_OFF
          : this.resolveDisplayCurrencyPatch(pricedOrg, body);

      const patch: Partial<typeof organizations.$inferInsert> = {
        name: body.name,
        locales: body.locales,
        defaultLocale: body.defaultLocale,
        ...(baseChanged ? { defaultCurrency: pricedOrg.defaultCurrency } : {}),
        ...currencyPatch,
        ...(body.menuTheme !== undefined ? { menuTheme: body.menuTheme } : {}),
      };
      // Nothing to write, e.g. a save that only repeats the current base currency.
      const hasChanges = Object.values(patch as Record<string, unknown>).some(
        (value) => value !== undefined,
      );
      const updated = hasChanges
        ? await this.tenancyRepo.updateOrganization(tx, ctx.orgId, patch)
        : org;
      if (!updated) {
        throw new NotFoundError();
      }
      if (baseChanged) {
        // Branches always price in the org's base currency.
        await this.tenancyRepo.setBranchesCurrency(tx, ctx.orgId, pricedOrg.defaultCurrency);
      }

      if (baseChanged || !sameMoneyDisplay(moneyDisplayForOrg(org), moneyDisplayForOrg(updated))) {
        await this.writeCatalogUpdated(tx, ctx.orgId);
      }

      return this.mapOrgSettings(tx, ctx.orgId);
    });

    if (
      body.name !== undefined ||
      body.locales !== undefined ||
      body.defaultLocale !== undefined ||
      body.defaultCurrency !== undefined ||
      body.menuTheme !== undefined ||
      displayCurrencyTouched(body)
    ) {
      this.purgeMenuCache(ctx.orgId);
    }

    return result;
  }

  async uploadLogo(ctx: RequestContext, file: Express.Multer.File) {
    this.logos.assertFileSize(file.size);
    const orgId = ctx.orgId;
    const { primaryKey } = await this.logos.processAndUpload(orgId, file.buffer);

    let previousLogoKey: string | null;
    try {
      previousLogoKey = await withOrg(this.db, orgId, async (tx) => {
        const org = await this.tenancyRepo.findOrganizationById(tx, orgId);
        if (!org) {
          throw new NotFoundError();
        }
        const priorKey = org.logoKey;
        const updated = await this.tenancyRepo.updateOrganization(tx, orgId, {
          logoKey: primaryKey,
        });
        if (!updated) {
          throw new NotFoundError();
        }
        return priorKey;
      });
    } catch (err: unknown) {
      await this.deleteLogoKeysBestEffort(primaryKey);
      throw err;
    }

    if (previousLogoKey !== null && previousLogoKey.length > 0) {
      await this.deleteLogoKeysBestEffort(previousLogoKey);
    }
    this.purgeMenuCache(orgId);

    const url = logoUrlFromKey(this.storage, primaryKey);
    if (!url) {
      throw new NotFoundError('Logo URL could not be resolved');
    }
    return { logoUrl: url };
  }

  async deleteLogo(ctx: RequestContext) {
    const orgId = ctx.orgId;
    const previousLogoKey = await withOrg(this.db, orgId, async (tx) => {
      const org = await this.tenancyRepo.findOrganizationById(tx, orgId);
      if (!org) {
        throw new NotFoundError();
      }
      const priorKey = org.logoKey;
      const updated = await this.tenancyRepo.updateOrganization(tx, orgId, { logoKey: null });
      if (!updated) {
        throw new NotFoundError();
      }
      return priorKey;
    });

    if (previousLogoKey !== null && previousLogoKey.length > 0) {
      await this.deleteLogoKeysBestEffort(previousLogoKey);
    }
    this.purgeMenuCache(orgId);
    return { logoUrl: null };
  }

  async uploadMenuCover(ctx: RequestContext, file: Express.Multer.File) {
    await this.assertMenuLookAllowed(ctx.orgId);
    this.logos.assertFileSize(file.size);
    const orgId = ctx.orgId;
    const { primaryKey } = await this.logos.processAndUploadCover(orgId, file.buffer);

    let previousKey: string | null;
    try {
      previousKey = await this.swapMenuCoverKey(orgId, primaryKey);
    } catch (err: unknown) {
      await this.deleteCoverKeysBestEffort(primaryKey);
      throw err;
    }

    // Purge first and wait: a cached menu must not point at a file we are about to delete.
    await this.purgeMenuCacheAndWait(orgId);
    await this.deleteCoverKeysBestEffort(previousKey);

    const menuCoverUrls = coverUrlsFromKey(this.storage, primaryKey);
    if (!menuCoverUrls) {
      throw new NotFoundError('Cover URL could not be resolved');
    }
    return { menuCoverUrls };
  }

  async deleteMenuCover(ctx: RequestContext) {
    const previousKey = await this.swapMenuCoverKey(ctx.orgId, null);
    await this.purgeMenuCacheAndWait(ctx.orgId);
    await this.deleteCoverKeysBestEffort(previousKey);
    return { menuCoverUrls: null };
  }

  /** Stores the new cover key and returns the one it replaced. */
  private swapMenuCoverKey(orgId: string, key: string | null): Promise<string | null> {
    return withOrg(this.db, orgId, async (tx) => {
      const org = await this.tenancyRepo.findOrganizationById(tx, orgId);
      if (!org) {
        throw new NotFoundError();
      }
      const updated = await this.tenancyRepo.updateOrganization(tx, orgId, { menuCoverKey: key });
      if (!updated) {
        throw new NotFoundError();
      }
      return org.menuCoverKey;
    });
  }

  private async deleteCoverKeysBestEffort(coverKey: string | null): Promise<void> {
    if (!coverKey) {
      return;
    }
    try {
      await this.logos.deleteCoverKeys(coverKey);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.logger.warn(`Failed to delete menu cover objects for key ${coverKey}: ${message}`);
    }
  }

  private async deleteLogoKeysBestEffort(logoKey: string): Promise<void> {
    try {
      await this.logos.deleteLogoKeys(logoKey);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.logger.warn(`Failed to delete logo objects for key ${logoKey}: ${message}`);
    }
  }

  logoUrlForOrg(logoKey: string | null | undefined): string | null {
    return logoUrlFromKey(this.storage, logoKey);
  }

  private async mapOrgSettings(tx: DrizzleTx, orgId: string) {
    const org = await this.tenancyRepo.findOrganizationById(tx, orgId);
    if (!org) {
      throw new NotFoundError();
    }
    return {
      name: org.name,
      slug: org.slug,
      defaultCurrency: org.defaultCurrency,
      baseCurrencyLocked: await this.tenancyRepo.orgHasOrders(tx, orgId),
      defaultLocale: org.defaultLocale as OrgLocaleCode,
      locales: org.locales as OrgLocaleCode[],
      logoUrl: this.logoUrlForOrg(org.logoKey),
      displayCurrency: org.displayCurrency,
      exchangeRate: org.exchangeRate,
      exchangeRateUpdatedAt: org.exchangeRateUpdatedAt?.toISOString() ?? null,
      displayItemStep: org.displayItemStep,
      displayTotalStep: org.displayTotalStep,
      menuTheme: menuThemeFromRow(org.menuTheme),
      menuCoverUrls: coverUrlsFromKey(this.storage, org.menuCoverKey),
      menuLookAllowed: await this.entitlements.can(orgId, MENU_LOOK_FEATURE, tx),
    };
  }

  /**
   * Columns to write for the display currency part of a settings patch. Choosing the base currency
   * (or null) turns the display currency off; any other currency needs an exchange rate.
   */
  private resolveDisplayCurrencyPatch(
    org: OrgRow,
    body: PatchOrgSettingsBody,
  ): Partial<typeof organizations.$inferInsert> {
    if (!displayCurrencyTouched(body)) {
      return {};
    }
    const requested =
      body.displayCurrency === undefined ? org.displayCurrency : body.displayCurrency;
    const nextCurrency = requested === org.defaultCurrency ? null : requested;
    if (nextCurrency === null) {
      if (body.exchangeRate !== undefined) {
        throw new ValidationError(
          'exchangeRate needs a display currency different from the base currency',
          {},
          'VALIDATION_ERROR',
        );
      }
      return DISPLAY_CURRENCY_OFF;
    }
    // A rate belongs to one currency pair: switching the display currency needs a new rate.
    const currencyChanged = nextCurrency !== org.displayCurrency;
    const nextRate = body.exchangeRate ?? (currencyChanged ? null : org.exchangeRate);
    if (nextRate === null) {
      throw new ValidationError(
        'exchangeRate is required when the display currency differs from the base currency',
        {},
        'EXCHANGE_RATE_REQUIRED',
      );
    }
    const rateChanged = currencyChanged || nextRate !== org.exchangeRate;
    // A newly picked currency starts from the rounding that suits it, unless the owner chose one.
    const fallbackSteps = currencyChanged ? defaultDisplaySteps(nextCurrency) : undefined;
    return {
      displayCurrency: nextCurrency,
      exchangeRate: nextRate,
      ...(rateChanged ? { exchangeRateUpdatedAt: this.clock.now() } : {}),
      displayItemStep: body.displayItemStep ?? fallbackSteps?.itemStep,
      displayTotalStep: body.displayTotalStep ?? fallbackSteps?.totalStep,
    };
  }

  /** Tells every POS in the org to refetch its menu, which carries the display currency. */
  private async writeCatalogUpdated(tx: DrizzleTx, orgId: string): Promise<void> {
    const branchIds = await this.tenancyRepo.listActiveBranchIds(tx, orgId);
    const version = this.clock.now().getTime();
    for (const branchId of branchIds) {
      const payload: CatalogRealtimePayload = { branchId, version };
      await this.outbox.write(tx, {
        orgId,
        branchId,
        type: CATALOG_UPDATED_EVENT,
        aggregateId: orgId,
        payload,
      });
    }
  }

  /** Active branch ids of the org, for callers outside tenancy (billing quantity). */
  listActiveBranchIds(tx: DrizzleTx, orgId: string): Promise<string[]> {
    return this.tenancyRepo.listActiveBranchIds(tx, orgId);
  }

  /** Public menu CDN purge that finishes before returning (logs on failure). */
  private purgeMenuCacheAndWait(orgId: string): Promise<void> {
    return purgeMenuCacheNow(this.db, this.tenancyRepo, this.menuCachePurger, orgId, this.logger);
  }

  /** Fire-and-forget public menu CDN purge for the org (logs on failure). */
  purgeMenuCache(orgId: string): void {
    scheduleMenuCachePurge(this.db, this.tenancyRepo, this.menuCachePurger, orgId, this.logger);
  }
}

/** Switching off also forgets the rounding, so switching on later starts from the defaults. */
const DISPLAY_CURRENCY_OFF = {
  displayCurrency: null,
  exchangeRate: null,
  exchangeRateUpdatedAt: null,
  displayItemStep: DEFAULT_DISPLAY_ITEM_STEP,
  displayTotalStep: DEFAULT_DISPLAY_TOTAL_STEP,
} satisfies Partial<typeof organizations.$inferInsert>;

function displayCurrencyTouched(body: PatchOrgSettingsBody): boolean {
  return (
    body.displayCurrency !== undefined ||
    body.exchangeRate !== undefined ||
    body.displayItemStep !== undefined ||
    body.displayTotalStep !== undefined
  );
}

function sameMoneyDisplay(a: MoneyDisplay | null, b: MoneyDisplay | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return (
    a.currency === b.currency &&
    a.rate === b.rate &&
    a.itemStep === b.itemStep &&
    a.totalStep === b.totalStep
  );
}
