class PomodoroTimer {
  constructor() {
    this.state = 'idle';        // 'idle' | 'running' | 'paused'
    this.mode = 'focus';        // 'focus' | 'shortBreak' | 'longBreak'
    this.totalSeconds = 25 * 60;
    this.remainingSeconds = 25 * 60;
    this.startTimestamp = null;
    this.accumulatedMs = 0;
    this.intervalId = null;
    this.onTick = null;         // (remainingSeconds, totalSeconds)
    this.onComplete = null;     // (mode)
  }

  start(mode, totalMinutes) {
    this.mode = mode;
    this.totalSeconds = totalMinutes * 60;
    this.remainingSeconds = this.totalSeconds;
    this.accumulatedMs = 0;
    this.startTimestamp = Date.now();
    this.state = 'running';
    this._tick();
    this.intervalId = setInterval(() => this._tick(), 200);
  }

  pause() {
    if (this.state !== 'running') return;
    this.accumulatedMs += Date.now() - this.startTimestamp;
    clearInterval(this.intervalId);
    this.state = 'paused';
  }

  resume() {
    if (this.state !== 'paused') return;
    this.startTimestamp = Date.now();
    this.state = 'running';
    this._tick();
    this.intervalId = setInterval(() => this._tick(), 200);
  }

  stop() {
    clearInterval(this.intervalId);
    this.intervalId = null;
    this.state = 'idle';
    this.mode = 'focus';
    this.remainingSeconds = 25 * 60;
    this.totalSeconds = 25 * 60;
  }

  _tick() {
    const elapsed = this.accumulatedMs + (Date.now() - this.startTimestamp);
    const remaining = Math.max(0, this.totalSeconds - Math.floor(elapsed / 1000));

    if (remaining !== this.remainingSeconds) {
      this.remainingSeconds = remaining;
      if (this.onTick) this.onTick(this.remainingSeconds, this.totalSeconds);
    }

    if (remaining <= 0) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      this.state = 'idle';
      if (this.onComplete) this.onComplete(this.mode);
    }
  }

  getProgress() {
    return 1 - (this.remainingSeconds / this.totalSeconds);
  }

  getProgressMs() {
    // Progress including sub-second precision for smooth ring animation
    if (this.state !== 'running') return this.getProgress();
    const elapsed = this.accumulatedMs + (Date.now() - this.startTimestamp);
    const progress = Math.min(1, elapsed / (this.totalSeconds * 1000));
    return progress;
  }
}