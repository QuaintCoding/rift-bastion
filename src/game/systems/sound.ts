import type { TowerTypeId } from '../config/towerConfig'

const pitch: Record<TowerTypeId, number> = {
  pulse_cannon: 860, railgun: 1450, cryo_emitter: 1120, plasma_mortar: 240,
}

export class SoundEffects {
  private muted = false
  private context?: AudioContext
  private output?: GainNode

  setMuted(muted: boolean) {
    this.muted = muted
    if (muted) this.dispose()
  }

  isMuted() { return this.muted }

  private tone(from: number, to: number, duration: number, type: OscillatorType = 'sine', volume = 0.045, delay = 0) {
    if (this.muted || typeof window === 'undefined') return
    try {
      const Context = window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Context) return
      const ctx = this.context ??= new Context()
      if (!this.output) {
        this.output = ctx.createGain()
        this.output.connect(ctx.destination)
      }
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
      const start = ctx.currentTime + delay
      const end = start + duration
      const osc = ctx.createOscillator()
      const envelope = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(from, start)
      osc.frequency.exponentialRampToValueAtTime(to, end)
      envelope.gain.setValueAtTime(0, start)
      envelope.gain.linearRampToValueAtTime(volume, start + 0.004)
      envelope.gain.exponentialRampToValueAtTime(0.0001, end)
      osc.connect(envelope)
      envelope.connect(this.output)
      osc.start(start)
      osc.stop(end)
    } catch {
      // Audio can be unavailable even when the constructor exists.
      this.dispose()
    }
  }

  playShot(id: TowerTypeId) { this.tone(pitch[id], pitch[id] / 3, 0.09, 'triangle', 0.024) }
  playHit(id: TowerTypeId) { this.tone(pitch[id] / 2, 65, 0.05, 'sine', 0.025) }
  playKill() { this.tone(320, 75, 0.12, 'triangle') }
  playUpgrade() { this.tone(480, 1440, 0.18) }
  playSell() { this.tone(960, 420, 0.13) }
  playWaveStart() { this.tone(260, 780, 0.2, 'triangle') }
  playCoreHit() { this.tone(155, 42, 0.21, 'sawtooth') }
  playEmp(): void {
    this.tone(1950, 48, 0.62, 'sawtooth', 0.035)
    this.tone(320, 35, 0.8, 'sine', 0.11, 0.04)
  }
  playRepair(): void {
    this.tone(523, 659, 0.34)
    this.tone(784, 1047, 0.5, 'sine', 0.06, 0.11)
  }
  playResult(won: boolean) {
    this.tone(won ? 440 : 330, won ? 1320 : 55, 0.22, 'triangle', 0.08)
    this.tone(won ? 660 : 220, won ? 1980 : 44, 0.21)
  }

  dispose() {
    try { this.output?.disconnect() } catch { /* already disconnected */ }
    try { void this.context?.close().catch(() => {}) } catch { /* unavailable */ }
    this.output = undefined
    this.context = undefined
  }
}

export const soundService = new SoundEffects()
