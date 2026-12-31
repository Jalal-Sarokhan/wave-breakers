"""Erzeugt die Soldaten-Rufe (client/public/sounds/voice/*.mp3) aus client/src/barks.json.

Stimme: Piper TTS "Thorsten" (de_DE-thorsten_emotional-medium), Datensatz CC0 -> frei nutzbar.
Je Ruf die passende Gefuehlslage (wuetend, ueberrascht, neutral ...), danach etwas "Rufen":
Hochpass, leichte Saettigung (drive), Stille abschneiden, Lautstaerke angleichen.

Aufruf (einmalig vorher: pip install piper-tts soundfile numpy
         python -m piper.download_voices --data-dir <voices> de_DE-thorsten_emotional-medium):
    python tools/gen_voices.py <voices-ordner>
"""
import json
import sys
import wave
import io
from pathlib import Path

import numpy as np
import soundfile as sf
from piper_tts import PiperVoice, SynthesisConfig

ROOT = Path(__file__).resolve().parents[1]
LINES = json.loads((ROOT / 'client/src/barks.json').read_text(encoding='utf-8'))
OUT = ROOT / 'client/public/sounds/voice'


def synth(voice, text, speaker, speed):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        voice.synthesize_wav(text, w, syn_config=SynthesisConfig(speaker_id=speaker, length_scale=speed, noise_scale=0.6, noise_w_scale=0.5))
    buf.seek(0)
    with wave.open(buf, 'rb') as w:
        sr = w.getframerate()
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return x, sr


def shout(x, sr, drive):
    # Hochpass (~140 Hz) gegen Dumpfheit
    a = np.exp(-2 * np.pi * 140 / sr)
    y = np.empty_like(x); prev_x = prev_y = 0.0
    for i, v in enumerate(x):
        prev_y = a * (prev_y + v - prev_x); prev_x = v; y[i] = prev_y
    y /= max(1e-6, np.abs(y).max())
    if drive > 0:                                    # gerufen: etwas Saettigung, klingt kraeftiger
        y = np.tanh(y * (1 + drive)) / np.tanh(1 + drive)
    # Stille vorne/hinten weg, kurze Blenden
    on = np.where(np.abs(y) > 0.02)[0]
    if len(on):
        y = y[max(0, on[0] - int(0.02 * sr)): on[-1] + int(0.08 * sr)]
    f = int(0.008 * sr)
    y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f)
    return (y * 0.89).astype(np.float32)


def main():
    vdir = Path(sys.argv[1])
    voice = PiperVoice.load(str(vdir / 'de_DE-thorsten_emotional-medium.onnx'))
    ids = voice.config.speaker_id_map
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for kind, d in LINES.items():
        for i, text in enumerate(d['lines']):
            x, sr = synth(voice, text, ids[d['emotion']], d['speed'])
            y = shout(x, sr, d['drive'])
            p = OUT / f'{kind}_{i}.mp3'
            sf.write(p, y, sr, format='MP3')
            total += p.stat().st_size
            print(f'{p.name}: {text}  ({len(y) / sr:.1f} s)')
    print(f'zusammen {total / 1024:.0f} KB')


if __name__ == '__main__':
    main()
