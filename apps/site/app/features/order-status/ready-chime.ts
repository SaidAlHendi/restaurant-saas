/** Two rising notes. Browsers only allow audio that was unlocked by a tap. */
export function createReadyChime(): { unlock: () => Promise<boolean>; play: () => void } {
  let context: AudioContext | null = null;

  return {
    async unlock() {
      try {
        context ??= new AudioContext();
        await context.resume();
        return context.state === 'running';
      } catch {
        return false;
      }
    },
    play() {
      if (context === null) {
        return;
      }
      const start = context.currentTime;
      for (const [index, frequency] of [880, 1318.5, 880, 1318.5].entries()) {
        const at = start + index * 0.22;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.4, at);
        gain.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(at);
        oscillator.stop(at + 0.2);
      }
    },
  };
}
