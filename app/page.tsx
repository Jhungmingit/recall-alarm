"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type Card = { id: string; question: string; answer: string };
type Phase = "loading" | "ringing" | "quiz" | "passed";

const today = () => new Date().toISOString().slice(0, 10);

function matches(input: string, answer: string) {
  const norm = (s: string) => s.trim().toLowerCase();
  const variants = answer.split(/[/,;]/).map((v) => v.trim());
  return variants.some((v) => norm(v) === norm(input));
}

function Bell({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="currentColor">
      <path d="M32 14c-8 0-14 6.3-14 14v8l-4 8h36l-4-8v-8c0-7.7-6-14-14-14z" />
      <circle cx="32" cy="50" r="4" />
    </svg>
  );
}

export default function Home() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [cards, setCards] = useState<Card[]>([]);
  const [quiz, setQuiz] = useState<Card[]>([]);
  const [qi, setQi] = useState(0);
  const [input, setInput] = useState("");
  const [wrong, setWrong] = useState(false);
  const [streak, setStreak] = useState(0);
  const [clock, setClock] = useState("");
  const [alarmTime, setAlarmTime] = useState("07:30");
  const [alarmSet, setAlarmSet] = useState(false);
  const [q, setQ] = useState("");
  const [a, setA] = useState("");
  const [adding, setAdding] = useState(false);
  const siren = useRef<{ ctx: AudioContext; t: ReturnType<typeof setInterval> } | null>(null);

  const startSiren = () => {
    if (siren.current) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    let hi = true;
    osc.frequency.value = 880;
    const t = setInterval(() => {
      hi = !hi;
      osc.frequency.value = hi ? 880 : 620;
    }, 400);
    osc.start();
    siren.current = { ctx, t };
  };

  const stopSiren = () => {
    if (!siren.current) return;
    clearInterval(siren.current.t);
    siren.current.ctx.close();
    siren.current = null;
  };

  const ring = () => {
    setPhase("ringing");
    startSiren();
  };

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from("cards").select("*").order("created_at");
      const list = (data as Card[]) ?? [];
      setCards(list);
      setStreak(Number(localStorage.getItem("ra_streak") ?? 0));
      setAlarmTime(localStorage.getItem("ra_alarm") ?? "07:30");
      if (localStorage.getItem("ra_pass") !== today()) {
        setPhase("ringing");
      } else {
        setPhase("passed");
      }
    };
    load();
  }, []);

  useEffect(() => {
    const tick = setInterval(() => {
      const now = new Date();
      setClock(
        now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      );
      const hm = now.toTimeString().slice(0, 5);
      if (
        alarmSet &&
        hm === alarmTime &&
        phase === "passed" &&
        localStorage.getItem("ra_pass") !== today()
      ) {
        ring();
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [alarmTime, alarmSet, phase]);

  useEffect(() => {
    if (phase === "ringing") startSiren();
    else stopSiren();
    return stopSiren;
  }, [phase]);

  const beginQuiz = () => {
    setQuiz(cards.slice(0, 5));
    setQi(0);
    setInput("");
    setPhase("quiz");
  };

  const submitAnswer = async () => {
    const card = quiz[qi];
    if (!matches(input, card.answer)) {
      setWrong(true);
      setTimeout(() => setWrong(false), 700);
      return;
    }
    await supabase.from("attempts").insert({ correct: true });
    if (qi + 1 < quiz.length) {
      setQi(qi + 1);
      setInput("");
    } else {
      const last = localStorage.getItem("ra_pass");
      const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      const next = last === yesterday ? streak + 1 : 1;
      localStorage.setItem("ra_pass", today());
      localStorage.setItem("ra_streak", String(next));
      setStreak(next);
      setPhase("passed");
    }
  };

  const addCard = async () => {
    if (!q.trim() || !a.trim()) return;
    setAdding(true);
    const { data } = await supabase
      .from("cards")
      .insert({ question: q.trim(), answer: a.trim() })
      .select()
      .single();
    if (data) setCards([...cards, data as Card]);
    setQ("");
    setA("");
    setAdding(false);
  };

  const saveAlarm = (v: string) => {
    setAlarmTime(v);
    localStorage.setItem("ra_alarm", v);
  };

  if (phase === "loading") {
    return (
      <main className="flex-1 grid place-items-center text-zinc-500">loading…</main>
    );
  }

  if (phase === "ringing") {
    return (
      <main className="animate-bg-alarm flex-1 grid place-items-center p-6">
        <div className="text-center space-y-8">
          <Bell className="animate-bell w-28 h-28 mx-auto text-red-500" />
          <div>
            <p className="font-mono text-6xl font-bold tracking-tight">{clock}</p>
            <p className="mt-3 text-red-300 text-lg">
              Review due. The alarm does not stop until you remember.
            </p>
          </div>
          <button
            onClick={beginQuiz}
            className="animate-ring-pulse rounded-full bg-red-500 px-12 py-5 text-2xl font-bold text-white hover:bg-red-400 transition"
          >
            DISMISS
          </button>
          <p className="text-sm text-red-400/80">
            {cards.length} cards in today&apos;s review
          </p>
        </div>
      </main>
    );
  }

  if (phase === "quiz") {
    const card = quiz[qi];
    return (
      <main className="animate-bg-alarm flex-1 grid place-items-center p-6">
        <div className={`w-full max-w-md space-y-6 ${wrong ? "animate-shake" : ""}`}>
          <div className="flex items-center justify-between text-sm text-red-300">
            <span className="flex items-center gap-2">
              <Bell className="w-4 h-4 animate-bell" /> still ringing…
            </span>
            <span>
              {qi + 1} / {quiz.length}
            </span>
          </div>
          <div className="rounded-2xl bg-zinc-900 border border-red-900 p-8 text-center">
            <p className="text-sm text-zinc-500 mb-2">what does this mean?</p>
            <p className="text-4xl font-bold">{card?.question}</p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitAnswer();
            }}
            className="space-y-3"
          >
            <input
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="type the answer"
              className="w-full rounded-xl bg-zinc-900 border border-zinc-700 focus:border-red-500 outline-none px-4 py-4 text-lg text-center"
            />
            <button className="w-full rounded-xl bg-red-500 py-4 font-bold text-white hover:bg-red-400 transition">
              ANSWER
            </button>
          </form>
          {wrong && (
            <p className="text-center text-red-400">wrong — the alarm keeps ringing</p>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 p-6 max-w-2xl mx-auto w-full space-y-10 py-10">
      <header className="text-center space-y-2">
        <Bell className="w-12 h-12 mx-auto text-red-500" />
        <h1 className="text-3xl font-bold">Recall Alarm</h1>
        <p className="text-zinc-400">
          It only stops ringing when you prove you remember.
        </p>
        <p className="font-mono text-2xl text-zinc-500">{clock}</p>
      </header>

      <section className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 text-center space-y-2">
        <p className="text-5xl">🔥 {streak}</p>
        <p className="text-zinc-400">day streak — review done for today</p>
        <button
          onClick={ring}
          className="mt-2 rounded-full border border-red-800 px-6 py-2 text-red-400 hover:bg-red-950 transition"
        >
          test the alarm
        </button>
      </section>

      <section className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4">
        <h2 className="font-bold text-lg">Morning alarm</h2>
        <div className="flex items-center gap-3">
          <input
            type="time"
            value={alarmTime}
            onChange={(e) => saveAlarm(e.target.value)}
            className="rounded-lg bg-zinc-800 border border-zinc-700 px-4 py-2 text-lg font-mono"
          />
          <button
            onClick={() => {
              setAlarmSet(!alarmSet);
              if (!alarmSet && "Notification" in window) Notification.requestPermission();
            }}
            className={`rounded-lg px-4 py-2 font-semibold transition ${
              alarmSet ? "bg-red-500 text-white" : "bg-zinc-800 text-zinc-300"
            }`}
          >
            {alarmSet ? "armed" : "arm alarm"}
          </button>
        </div>
        <p className="text-sm text-zinc-500">
          Keep this tab open — when the time hits, it rings and locks until you pass
          the quiz.
        </p>
      </section>

      <section className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4">
        <h2 className="font-bold text-lg">Add a card — what did you study today?</h2>
        <div className="flex gap-3">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="사과"
            className="flex-1 rounded-lg bg-zinc-800 border border-zinc-700 px-4 py-3"
          />
          <input
            value={a}
            onChange={(e) => setA(e.target.value)}
            placeholder="apple"
            className="flex-1 rounded-lg bg-zinc-800 border border-zinc-700 px-4 py-3"
          />
          <button
            onClick={addCard}
            disabled={adding}
            className="rounded-lg bg-red-500 px-6 font-bold text-white hover:bg-red-400 transition disabled:opacity-50"
          >
            +
          </button>
        </div>
        <ul className="divide-y divide-zinc-800 text-sm">
          {cards.map((c) => (
            <li key={c.id} className="py-2 flex justify-between">
              <span>{c.question}</span>
              <span className="text-zinc-500">{c.answer}</span>
            </li>
          ))}
        </ul>
      </section>

      <footer className="text-center text-xs text-zinc-600">
        powered by supabase — every card & attempt is a real row in postgres
      </footer>
    </main>
  );
}
