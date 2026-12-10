"use client";

import { useEffect, useRef, useState } from "react";

type Chime = { context: AudioContext; output: GainNode };

const christmasTracks = [
  "/audio/jingle-bells.mp3",
  "/audio/deck-the-halls.mp3",
  "/audio/we-wish-you-a-merry-christmas.mp3",
  "/audio/joy-to-the-world.mp3",
  "/audio/good-king-wenceslas.mp3",
];

export default function useChristmasAudio() {
  const [playing, setPlaying] = useState(false);
  const music = useRef<HTMLAudioElement | null>(null);
  const track = useRef(0);
  const chime = useRef<Chime | null>(null);
  const muted = useRef(false);
  const requested = useRef(false);
  const playbackAttempt = useRef(0);

  useEffect(() => () => {
    playbackAttempt.current++;
    requested.current = false;
    if (music.current) {
      music.current.onended = null;
      music.current.pause();
    }
    music.current = null;
    track.current = 0;
    if (chime.current && chime.current.context.state !== "closed") {
      void chime.current.context.close().catch(() => {});
    }
    chime.current = null;
  }, []);

  function playTrack(audio: HTMLAudioElement) {
    const attempt = ++playbackAttempt.current;
    setPlaying(true);
    void audio.play().catch(() => {
      if (playbackAttempt.current !== attempt) return;
      requested.current = false;
      setPlaying(false);
    });
  }

  function start() {
    if (muted.current || requested.current) return;

    if (!music.current) {
      const audio = new Audio(christmasTracks[track.current]);
      audio.onended = () => {
        track.current = (track.current + 1) % christmasTracks.length;
        audio.src = christmasTracks[track.current];
        if (requested.current) playTrack(audio);
      };
      music.current = audio;
    }
    requested.current = true;

    try {
      if (!chime.current) {
        const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Context) {
          const context = new Context();
          const output = context.createGain();
          output.connect(context.destination);
          chime.current = { context, output };
        }
      }
      if (chime.current) {
        const { context, output } = chime.current;
        output.gain.value = 1;
        if (context.state !== "running") void context.resume().catch(() => {});
      }
    } catch {
      // Music remains available if this browser cannot open a Web Audio output.
    }

    playTrack(music.current);
  }

  function toggle() {
    if (!requested.current) {
      muted.current = false;
      start();
      return;
    }

    muted.current = true;
    requested.current = false;
    playbackAttempt.current++;
    music.current?.pause();
    if (chime.current) chime.current.output.gain.value = 0;
    setPlaying(false);
  }

  function playHang() {
    if (!requested.current || !chime.current || chime.current.context.state !== "running") return;
    const { context, output } = chime.current;
    const time = context.currentTime;
    const partials = [
      { frequency: 783.99, level: .056, delay: 0, decay: .62 },
      { frequency: 1174.66, level: .032, delay: .028, decay: .51 },
      { frequency: 1580.32, level: .013, delay: 0, decay: .38 },
      { frequency: 2377.44, level: .006, delay: .026, decay: .23 },
    ];

    for (const { frequency, level, delay, decay } of partials) {
      const tone = context.createOscillator();
      const envelope = context.createGain();
      const startTime = time + delay;
      const endTime = startTime + decay;
      tone.frequency.value = frequency;
      envelope.gain.setValueAtTime(.0001, startTime);
      envelope.gain.exponentialRampToValueAtTime(level, startTime + .014);
      envelope.gain.exponentialRampToValueAtTime(.0001, endTime);
      tone.connect(envelope).connect(output);
      tone.start(startTime);
      tone.stop(endTime);
      tone.onended = () => {
        tone.disconnect();
        envelope.disconnect();
      };
    }
  }

  return { playing, toggle, start, playHang };
}
