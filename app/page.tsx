"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

const isNative = Capacitor.isNativePlatform();
const notifId = (alarmId: string) =>
  [...alarmId].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 2147483647;

async function scheduleAlarm(al: { id: string; type: "quiz" | "checklist"; time: string }) {
  if (!isNative) return;
  await LocalNotifications.requestPermissions();
  const [h, m] = al.time.split(":").map(Number);
  await LocalNotifications.schedule({
    notifications: [
      {
        id: notifId(al.id),
        title: al.type === "quiz" ? "Words review due" : "Before you leave",
        body: "RecallAlarm is ringing — clear your check to silence it",
        schedule: { every: "day", on: { hour: h, minute: m } },
        extra: { type: al.type },
      },
    ],
  });
}

async function cancelAlarm(id: string) {
  if (!isNative) return;
  await LocalNotifications.cancel({ notifications: [{ id: notifId(id) }] });
}

type Card = { id: string; question: string; answer: string; lapses: number };
type CheckItem = { id: string; label: string };
type AlarmType = "quiz" | "checklist";
type Alarm = { id: string; type: AlarmType; time: string; armed: boolean };
type Phase = "loading" | "ringing" | "snoozed" | "quiz" | "checklist" | "passed";
type Mode = AlarmType;

const today = () => new Date().toISOString().slice(0, 10);
const SNOOZE_SECONDS = 20;
const RING_LIMIT = 600;

const DEFAULT_ALARMS: Alarm[] = [
  { id: "a1", type: "quiz", time: "07:30", armed: false },
  { id: "a2", type: "checklist", time: "08:45", armed: false },
];

const STARTER_CARDS = [
  { question: "사과", answer: "apple" },
  { question: "학교", answer: "school" },
  { question: "물", answer: "water" },
  { question: "고양이", answer: "cat" },
  { question: "감사합니다", answer: "thank you" },
];

const STARTER_ITEMS = [
  "turn the heater off",
  "laptop packed",
  "keys",
  "wallet",
  "windows closed",
  "charger",
];

function matches(input: string, answer: string) {
  const norm = (s: string) => s.trim().toLowerCase();
  return answer
    .split(/[/,;]/)
    .map((v) => v.trim())
    .some((v) => norm(v) === norm(input));
}

function Bell({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="currentColor">
      <path d="M32 14c-8 0-14 6.3-14 14v8l-4 8h36l-4-8v-8c0-7.7-6-14-14-14z" />
      <circle cx="32" cy="50" r="4" />
    </svg>
  );
}

function Equalizer() {
  return (
    <div className="flex items-end gap-1 h-6" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="eq-bar w-1 rounded-full bg-red-400" />
      ))}
    </div>
  );
}

function Presence({ count }: { count: number }) {
  return (
    <div className="fixed top-4 right-4 z-50 flex items-center gap-2 rounded-full bg-zinc-900/80 backdrop-blur border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400">
      <span className="relative flex h-2 w-2">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
      </span>
      {count} reviewing now
    </div>
  );
}

export default function Home() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [mode, setMode] = useState<Mode>("quiz");
  const [cards, setCards] = useState<Card[]>([]);
  const [items, setItems] = useState<CheckItem[]>([]);
  const [alarms, setAlarms] = useState<Alarm[]>(DEFAULT_ALARMS);
  const [quiz, setQuiz] = useState<Card[]>([]);
  const [qi, setQi] = useState(0);
  const [input, setInput] = useState("");
  const [wrong, setWrong] = useState(false);
  const [streak, setStreak] = useState(0);
  const [clock, setClock] = useState("");
  const [quizDone, setQuizDone] = useState(false);
  const [checkDone, setCheckDone] = useState(false);
  const [q, setQ] = useState("");
  const [a, setA] = useState("");
  const [adding, setAdding] = useState(false);
  const [newItem, setNewItem] = useState("");
  const [online, setOnline] = useState(1);
  const [snoozes, setSnoozes] = useState(0);
  const [snoozeLeft, setSnoozeLeft] = useState(0);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [ringLeft, setRingLeft] = useState(RING_LIMIT);
  const [gaveUp, setGaveUp] = useState(false);
  const [sound, setSound] = useState<"beep" | "siren" | "chime">("beep");
  const soundRef = useRef<"beep" | "siren" | "chime">("beep");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isAnon, setIsAnon] = useState(true);
  const [emailInput, setEmailInput] = useState("");
  const [linkSent, setLinkSent] = useState(false);
  const siren = useRef<{ ctx: AudioContext; t: ReturnType<typeof setInterval> } | null>(null);
  const snoozeTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const ringStart = useRef<number | null>(null);
  const lastFired = useRef<string | null>(null);

  const startSiren = () => {
    if (siren.current) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    let t: ReturnType<typeof setInterval>;
    if (soundRef.current === "siren") {
      osc.type = "sine";
      let f = 600, d = 20;
      osc.frequency.value = f;
      t = setInterval(() => {
        f += d;
        if (f >= 1200 || f <= 600) d = -d;
        osc.frequency.value = f;
      }, 50);
    } else if (soundRef.current === "chime") {
      osc.type = "triangle";
      const notes = [523, 659, 784];
      let i = 0;
      osc.frequency.value = notes[0];
      t = setInterval(() => {
        i = (i + 1) % notes.length;
        osc.frequency.value = notes[i];
      }, 350);
    } else {
      osc.type = "square";
      let hi = true;
      osc.frequency.value = 880;
      t = setInterval(() => {
        hi = !hi;
        osc.frequency.value = hi ? 880 : 620;
      }, 400);
    }
    osc.start();
    siren.current = { ctx, t };
    const resume = () => {
      ctx.resume();
      document.removeEventListener("pointerdown", resume);
    };
    document.addEventListener("pointerdown", resume);
  };

  const stopSiren = () => {
    if (!siren.current) return;
    clearInterval(siren.current.t);
    siren.current.ctx.close().catch(() => {});
    siren.current = null;
  };

  const ring = (m: Mode) => {
    if (!ringStart.current) ringStart.current = Date.now();
    setMode(m);
    setPhase("ringing");
    startSiren();
  };

  const mercySilence = () => {
    ringStart.current = null;
    setGaveUp(true);
    setPhase("passed");
  };

  const doneFor = (t: AlarmType) =>
    localStorage.getItem(t === "quiz" ? "ra_done_quiz" : "ra_done_checklist") === today();

  const saveAlarms = (next: Alarm[]) => {
    setAlarms(next);
    localStorage.setItem("ra_alarms", JSON.stringify(next));
  };

  const patchAlarm = (id: string, patch: Partial<Alarm>) => {
    const next = alarms.map((al) => (al.id === id ? { ...al, ...patch } : al));
    saveAlarms(next);
    const al = next.find((a) => a.id === id);
    if (!al) return;
    if (patch.armed === true || (al.armed && (patch.time || patch.type))) scheduleAlarm(al);
    if (patch.armed === false) cancelAlarm(id);
  };

  const addAlarm = () =>
    saveAlarms([
      ...alarms,
      { id: `a${Date.now()}`, type: "quiz", time: "12:00", armed: false },
    ]);

  const removeAlarm = (id: string) => {
    cancelAlarm(id);
    saveAlarms(alarms.filter((al) => al.id !== id));
  };

  useEffect(() => {
    const load = async () => {
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session) await supabase.auth.signInAnonymously();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      setUserEmail(user?.email ?? null);
      setIsAnon(user?.is_anonymous ?? true);
      const [{ data: cardData }, { data: itemData }] = await Promise.all([
        supabase.from("cards").select("*").order("created_at"),
        supabase.from("checklist").select("*").order("created_at"),
      ]);
      let cardList = (cardData as Card[]) ?? [];
      let itemList = (itemData as CheckItem[]) ?? [];
      if (!cardList.length) {
        const { data } = await supabase.from("cards").insert(STARTER_CARDS).select();
        cardList = (data as Card[]) ?? [];
      }
      if (!itemList.length) {
        const { data } = await supabase
          .from("checklist")
          .insert(STARTER_ITEMS.map((label) => ({ label })))
          .select();
        itemList = (data as CheckItem[]) ?? [];
      }
      setCards(cardList);
      setItems(itemList);
      setStreak(Number(localStorage.getItem("ra_streak") ?? 0));
      const s = localStorage.getItem("ra_sound");
      if (s === "siren" || s === "chime" || s === "beep") {
        setSound(s);
        soundRef.current = s;
      }
      const saved = localStorage.getItem("ra_alarms");
      if (saved) {
        try {
          setAlarms(JSON.parse(saved));
        } catch {}
      }
      const qd = doneFor("quiz") || !cardList.length;
      const cd = doneFor("checklist") || !itemList.length;
      setQuizDone(qd);
      setCheckDone(cd);
      setPhase("passed");
    };
    load();
    if (isNative) {
      LocalNotifications.addListener("localNotificationActionPerformed", (e) => {
        ring(e.notification.extra?.type === "checklist" ? "checklist" : "quiz");
      });
    }
  }, []);

  useEffect(() => {
    const ch = supabase
      .channel("study-room")
      .on("presence", { event: "sync" }, () => {
        setOnline(Math.max(1, Object.keys(ch.presenceState()).length));
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") await ch.track({ t: Date.now() });
      });
    return () => {
      ch.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const tick = setInterval(() => {
      const now = new Date();
      setClock(now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
      const hm = now.toTimeString().slice(0, 5);
      if (phase === "passed") {
        const due = alarms.find(
          (al) =>
            al.armed &&
            al.time === hm &&
            lastFired.current !== `${al.id}:${hm}` &&
            (al.type === "quiz" ? cards.length : items.length)
        );
        if (due) {
          lastFired.current = `${due.id}:${hm}`;
          ring(due.type);
        }
      }
      if (ringStart.current && phase !== "passed" && phase !== "snoozed") {
        const left = Math.max(0, RING_LIMIT - Math.floor((Date.now() - ringStart.current) / 1000));
        setRingLeft(left);
        if (left === 0) mercySilence();
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [alarms, phase, cards.length, items.length]);

  useEffect(() => {
    if (phase === "ringing" || phase === "quiz" || phase === "checklist") startSiren();
    else stopSiren();
    return stopSiren;
  }, [phase]);

  const begin = () => {
    setChecked(new Set());
    if (mode === "checklist" || !cards.length) {
      setPhase("checklist");
      return;
    }
    const sorted = [...cards].sort((x, y) => y.lapses - x.lapses);
    setQuiz(sorted.slice(0, Math.min(5 + snoozes, sorted.length)));
    setQi(0);
    setInput("");
    setPhase("quiz");
  };

  const snooze = () => {
    setSnoozes((s) => s + 1);
    setSnoozeLeft(SNOOZE_SECONDS);
    setPhase("snoozed");
    snoozeTimer.current = setInterval(() => {
      setSnoozeLeft((s) => {
        if (s <= 1) {
          clearInterval(snoozeTimer.current!);
          ring(mode);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
  };

  const markDone = (m: AlarmType) => {
    localStorage.setItem(m === "quiz" ? "ra_done_quiz" : "ra_done_checklist", today());
    if (m === "quiz") setQuizDone(true);
    else setCheckDone(true);
  };

  const finishPass = () => {
    ringStart.current = null;
    setGaveUp(false);
    if (mode !== "checklist") markDone("quiz");
    if (mode !== "quiz") markDone("checklist");
    if (localStorage.getItem("ra_pass") !== today()) {
      const last = localStorage.getItem("ra_pass");
      const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      const next = last === yesterday ? streak + 1 : 1;
      localStorage.setItem("ra_pass", today());
      localStorage.setItem("ra_streak", String(next));
      setStreak(next);
    }
    setPhase("passed");
  };

  const submitAnswer = async () => {
    const card = quiz[qi];
    if (!card) return;
    if (!matches(input, card.answer)) {
      setWrong(true);
      await supabase.from("attempts").insert({ correct: false });
      setTimeout(() => setWrong(false), 700);
      return;
    }
    await supabase.from("attempts").insert({ correct: true });
    if (qi + 1 < quiz.length) {
      setQi(qi + 1);
      setInput("");
    } else {
      finishPass();
    }
  };

  const toggleCheck = (id: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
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

  const addItem = async () => {
    if (!newItem.trim()) return;
    const { data } = await supabase
      .from("checklist")
      .insert({ label: newItem.trim() })
      .select()
      .single();
    if (data) setItems([...items, data as CheckItem]);
    setNewItem("");
  };

  const removeItem = async (id: string) => {
    setItems(items.filter((i) => i.id !== id));
    await supabase.from("checklist").delete().eq("id", id);
  };

  const removeCard = async (id: string) => {
    setCards(cards.filter((c) => c.id !== id));
    await supabase.from("cards").delete().eq("id", id);
  };

  const changeSound = (s: "beep" | "siren" | "chime") => {
    setSound(s);
    soundRef.current = s;
    localStorage.setItem("ra_sound", s);
    if (siren.current) {
      stopSiren();
      startSiren();
    }
  };

  const sendLink = async () => {
    const email = emailInput.trim();
    if (!email) return;
    if (isAnon) {
      // upgrading an anonymous account keeps the same user id — data carries over
      await supabase.auth.updateUser({ email });
    } else {
      await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: window.location.origin },
      });
    }
    setLinkSent(true);
  };

  const ringLabel =
    mode === "quiz"
      ? "words review due — prove you remember"
      : "leaving check due — tick everything before you go";

  if (phase === "loading") {
    return <main className="flex-1 grid place-items-center text-zinc-500">loading…</main>;
  }

  if (phase === "ringing") {
    return (
      <main className="alarm-glow animate-bg-alarm flex-1 grid place-items-center p-6">
        <Presence count={online} />
        <div className="text-center space-y-8 animate-fade-up">
          <div className="relative">
            <Bell className="animate-bell w-32 h-32 mx-auto text-red-500 drop-shadow-[0_0_30px_rgba(239,68,68,0.6)]" />
            <div className="absolute -right-12 top-1/2 -translate-y-1/2 hidden sm:block">
              <Equalizer />
            </div>
          </div>
          <div>
            <p className="font-mono text-6xl md:text-7xl font-bold tracking-tight tabular-nums">
              {clock}
            </p>
            <p className="mt-4 text-red-200/90 text-lg font-medium">{ringLabel}</p>
          </div>
          <div className="space-y-3">
            <button
              onClick={begin}
              className="animate-ring-pulse rounded-full bg-red-500 px-14 py-5 text-2xl font-extrabold text-white tracking-wide hover:bg-red-400 transition active:scale-95"
            >
              DISMISS
            </button>
            <div>
              <button
                onClick={snooze}
                className="rounded-full border border-red-800/60 px-6 py-2 text-sm text-red-300/80 hover:bg-red-950/50 transition"
              >
                snooze {SNOOZE_SECONDS}s — but +1 question
              </button>
            </div>
          </div>
          <p className="text-sm text-red-400/70">
            {mode === "quiz"
              ? `${Math.min(5 + snoozes, cards.length)} words today`
              : `${items.length} leaving checks`}
            {snoozes > 0 && ` · snoozed ${snoozes}×`}
          </p>
          <p className="text-xs text-red-500/50 font-mono">
            outlast it {Math.floor(ringLeft / 60)}:{String(ringLeft % 60).padStart(2, "0")} and it gives up — but no streak
          </p>
        </div>
      </main>
    );
  }

  if (phase === "snoozed") {
    return (
      <main className="flex-1 grid place-items-center p-6 bg-zinc-950">
        <Presence count={online} />
        <div className="text-center space-y-6 animate-fade-up">
          <p className="text-6xl">😴</p>
          <p className="text-zinc-400 text-lg">snoozing… it&apos;ll be back</p>
          <p className="font-mono text-5xl font-bold text-red-400 tabular-nums">{snoozeLeft}s</p>
          <p className="text-sm text-zinc-600">
            your quiz grew to {Math.min(5 + snoozes, cards.length)} questions
          </p>
        </div>
      </main>
    );
  }

  if (phase === "quiz") {
    const card = quiz[qi];
    const pct = Math.round((qi / quiz.length) * 100);
    return (
      <main className="alarm-glow animate-bg-alarm flex-1 grid place-items-center p-6">
        <Presence count={online} />
        <div className={`w-full max-w-md space-y-6 animate-fade-up ${wrong ? "animate-shake" : ""}`}>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm text-red-200/80">
              <span className="flex items-center gap-2">
                <Bell className="w-4 h-4 animate-bell text-red-400" />
                "recall the words"
              </span>
              <span className="font-mono">
                {qi + 1} / {quiz.length}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-red-950 overflow-hidden">
              <div
                className="h-full bg-red-400 rounded-full transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
          <div className="rounded-3xl bg-zinc-950/80 border border-red-900/60 p-10 text-center backdrop-blur">
            <p className="text-xs uppercase tracking-widest text-zinc-500 mb-3">
              what does this mean?
            </p>
            <p className="text-5xl font-bold leading-tight">{card?.question}</p>
            {card && card.lapses > 0 && (
              <p className="mt-3 text-xs text-amber-400/80">
                you&apos;ve forgotten this {card.lapses}× before
              </p>
            )}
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
              className="w-full rounded-2xl bg-zinc-950/80 border border-zinc-700 focus:border-red-400 outline-none px-5 py-4 text-lg text-center transition"
            />
            <button className="w-full rounded-2xl bg-red-500 py-4 font-bold text-lg text-white hover:bg-red-400 transition active:scale-[0.98]">
              ANSWER
            </button>
          </form>
          {wrong && (
            <p className="text-center text-red-300 animate-fade-up">
              wrong — the alarm keeps ringing
            </p>
          )}
        </div>
      </main>
    );
  }

  if (phase === "checklist") {
    const left = items.length - checked.size;
    return (
      <main className="alarm-glow animate-bg-alarm flex-1 grid place-items-center p-6">
        <Presence count={online} />
        <div className="w-full max-w-md space-y-6 animate-fade-up">
          <div className="flex items-center justify-between text-sm text-red-200/80">
            <span className="flex items-center gap-2">
              <Bell className="w-4 h-4 animate-bell text-red-400" />
              "before you leave"
            </span>
            <span className="font-mono">{left} left</span>
          </div>
          <div className="rounded-3xl bg-zinc-950/80 border border-red-900/60 p-6 backdrop-blur space-y-3">
            <p className="text-center text-red-200/90 font-medium">
              You can&apos;t silence this until every box is ticked. No swiping away.
            </p>
            <ul className="space-y-2 pt-2">
              {items.map((item) => {
                const on = checked.has(item.id);
                return (
                  <li key={item.id}>
                    <button
                      onClick={() => toggleCheck(item.id)}
                      className={`w-full flex items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition active:scale-[0.99] ${
                        on
                          ? "bg-emerald-950/40 border-emerald-700/50 text-emerald-200"
                          : "bg-zinc-900/60 border-zinc-700 hover:border-zinc-500"
                      }`}
                    >
                      <span
                        className={`grid place-items-center w-6 h-6 rounded-md border-2 transition ${
                          on ? "bg-emerald-500 border-emerald-500" : "border-zinc-600"
                        }`}
                      >
                        {on && (
                          <svg viewBox="0 0 24 24" className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth="3">
                            <path d="M4 12.5l5 5L20 6.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </span>
                      <span className={on ? "line-through opacity-70" : ""}>{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <button
            onClick={finishPass}
            disabled={left > 0}
            className="w-full rounded-2xl bg-red-500 py-4 font-bold text-lg text-white hover:bg-red-400 transition active:scale-[0.98] disabled:opacity-40 disabled:hover:bg-red-500"
          >
            {left > 0 ? `${left} thing${left > 1 ? "s" : ""} still unchecked` : "SILENCE THE ALARM"}
          </button>
        </div>
      </main>
    );
  }

  const pending = !quizDone && cards.length ? "quiz" : !checkDone && items.length ? "checklist" : null;
  const pendingMode: Mode = pending ?? "quiz";

  return (
    <main className="calm-glow flex-1 p-6">
      <Presence count={online} />
      <div className="max-w-2xl mx-auto w-full space-y-8 py-10">
        <header className="text-center space-y-3 animate-fade-up">
          <div className="animate-pop inline-grid place-items-center w-20 h-20 rounded-full bg-emerald-500/15 border border-emerald-500/30">
            <svg viewBox="0 0 24 24" className="w-10 h-10 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M4 12.5l5 5L20 6.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">RecallAlarm</h1>
          {gaveUp ? (
            <p className="text-amber-400/90">
              fine, it gave up after 10 minutes — no streak today
            </p>
          ) : (
            <div className="space-y-2">
              {pending ? (
                <p className="text-amber-400/90">
                  still due: {pending === "quiz" ? "words review" : "leaving checklist"}
                </p>
              ) : (
                <p className="text-zinc-400">all clear. see you tomorrow.</p>
              )}
              <button
                onClick={() => ring(pendingMode)}
                className="rounded-full bg-red-500 px-6 py-2 text-sm font-bold text-white hover:bg-red-400 transition"
              >
                {pending ? "do it now" : "🔔 demo the alarm"}
              </button>
            </div>
          )}
          <p className="font-mono text-xl text-zinc-600 tabular-nums">{clock}</p>
        </header>

        <section className="grid grid-cols-3 gap-4 animate-fade-up">
          <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-5 text-center">
            <p className="text-4xl font-bold text-orange-400">🔥 {streak}</p>
            <p className="mt-1 text-sm text-zinc-500">day streak</p>
          </div>
          <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-5 text-center">
            <p className="text-4xl font-bold">{cards.length}</p>
            <p className="mt-1 text-sm text-zinc-500">
              words {quizDone ? "· done ✓" : "· due"}
            </p>
          </div>
          <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-5 text-center">
            <p className="text-4xl font-bold">{items.length}</p>
            <p className="mt-1 text-sm text-zinc-500">
              checks {checkDone ? "· done ✓" : "· due"}
            </p>
          </div>
        </section>

        <section className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-6 space-y-4 animate-fade-up">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-lg">Alarms</h2>
            <button
              onClick={addAlarm}
              className="rounded-lg bg-zinc-800 px-4 py-1.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 transition"
            >
              + add alarm
            </button>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-zinc-500">sound</span>
            <div className="flex rounded-lg bg-zinc-950 border border-zinc-800 p-0.5 text-xs font-semibold">
              {(["beep", "siren", "chime"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => changeSound(s)}
                  className={`rounded-md px-4 py-1.5 transition capitalize ${
                    sound === s ? "bg-red-500 text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          {alarms.map((al) => {
            const disabled = al.type === "quiz" ? !cards.length : !items.length;
            return (
              <div
                key={al.id}
                className="rounded-xl bg-zinc-950/60 border border-zinc-800 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex rounded-lg bg-zinc-900 border border-zinc-800 p-0.5 text-xs font-semibold">
                    {(["quiz", "checklist"] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => patchAlarm(al.id, { type: t })}
                        className={`rounded-md px-3 py-1.5 transition ${
                          al.type === t
                            ? "bg-red-500 text-white"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {t === "quiz" ? "words" : "leaving"}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => ring(al.type)}
                      disabled={disabled}
                      className="rounded-lg border border-red-900 px-3 py-1.5 text-xs text-red-400 hover:bg-red-950/60 transition disabled:opacity-40"
                    >
                      test
                    </button>
                    <button
                      onClick={() => removeAlarm(al.id)}
                      className="text-zinc-600 hover:text-red-400 transition px-1"
                      aria-label="remove alarm"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="time"
                    value={al.time}
                    onChange={(e) => patchAlarm(al.id, { time: e.target.value })}
                    className="rounded-xl bg-zinc-900 border border-zinc-700 px-4 py-2 text-lg font-mono"
                  />
                  <button
                    onClick={() => patchAlarm(al.id, { armed: !al.armed })}
                    disabled={disabled}
                    className={`rounded-xl px-5 py-2 font-semibold transition disabled:opacity-40 ${
                      al.armed
                        ? "bg-red-500 text-white"
                        : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                    }`}
                  >
                    {al.armed ? "armed" : "arm"}
                  </button>
                </div>
              </div>
            );
          })}
          <p className="text-sm text-zinc-600">
            Keep the tab open — when a time hits, that alarm rings and locks until you
            clear its challenge.
          </p>
        </section>

        <section className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-6 space-y-4 animate-fade-up">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-lg">Sync across devices</h2>
            <span className="text-xs text-zinc-500">
              {isAnon ? "guest account" : "signed in"}
            </span>
          </div>
          {userEmail ? (
            <p className="text-sm text-emerald-400">
              linked to {userEmail} — your data follows you on every device
            </p>
          ) : linkSent ? (
            <p className="text-sm text-emerald-400">
              check your inbox — tap the link to lock this account to your email
            </p>
          ) : (
            <>
              <p className="text-sm text-zinc-500">
                Your deck is on a guest account right now. Add your email to keep it
                on every device — nothing is lost.
              </p>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && sendLink()}
                  placeholder="you@email.com"
                  className="flex-1 min-w-0 rounded-xl bg-zinc-950 border border-zinc-700 focus:border-red-400 outline-none px-4 py-3 transition"
                />
                <button
                  onClick={sendLink}
                  className="rounded-xl bg-red-500 px-5 font-bold text-white hover:bg-red-400 transition"
                >
                  link
                </button>
              </div>
            </>
          )}
        </section>

        <section className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-6 space-y-4 animate-fade-up">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-lg">Before you leave</h2>
            <span className="text-xs text-zinc-500">must check all to silence the alarm</span>
          </div>
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-xl bg-zinc-950/60 border border-zinc-800 px-4 py-3 group"
              >
                <span className="w-2 h-2 rounded-full bg-red-400/70" />
                <span className="flex-1">{item.label}</span>
                <button
                  onClick={() => removeItem(item.id)}
                  className="text-zinc-600 hover:text-red-400 transition opacity-0 group-hover:opacity-100"
                  aria-label={`remove ${item.label}`}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addItem()}
              placeholder="e.g. turn the stove off"
              className="flex-1 min-w-0 rounded-xl bg-zinc-950 border border-zinc-700 focus:border-red-400 outline-none px-4 py-3 transition"
            />
            <button
              onClick={addItem}
              className="rounded-xl bg-red-500 px-6 font-bold text-white text-lg hover:bg-red-400 transition"
            >
              +
            </button>
          </div>
        </section>

        <section className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-6 space-y-4 animate-fade-up">
          <h2 className="font-bold text-lg">Add a word — what did you study today?</h2>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="사과"
              className="flex-1 min-w-0 rounded-xl bg-zinc-950 border border-zinc-700 focus:border-red-400 outline-none px-4 py-3 transition"
            />
            <input
              value={a}
              onChange={(e) => setA(e.target.value)}
              placeholder="apple"
              className="flex-1 min-w-0 rounded-xl bg-zinc-950 border border-zinc-700 focus:border-red-400 outline-none px-4 py-3 transition"
            />
            <button
              onClick={addCard}
              disabled={adding}
              className="rounded-xl bg-red-500 px-6 font-bold text-white text-lg hover:bg-red-400 transition disabled:opacity-50"
            >
              +
            </button>
          </div>
          <ul className="divide-y divide-zinc-800/60 text-sm">
            {cards.map((c) => (
              <li key={c.id} className="py-2.5 flex justify-between items-center group">
                <span>{c.question}</span>
                <span className="flex items-center gap-3">
                  <span className="text-zinc-500">{c.answer}</span>
                  {c.lapses > 0 && (
                    <span className="text-xs rounded-full bg-amber-500/10 text-amber-400 px-2 py-0.5">
                      forgot {c.lapses}×
                    </span>
                  )}
                  <button
                    onClick={() => removeCard(c.id)}
                    className="text-zinc-600 hover:text-red-400 transition opacity-0 group-hover:opacity-100"
                    aria-label={`remove ${c.question}`}
                  >
                    ✕
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <footer className="text-center text-xs text-zinc-600 space-y-1 pb-4">
          <p>the alarm that only stops when you prove you remember</p>
          <p className="text-zinc-700">supabase · database + realtime presence</p>
        </footer>
      </div>
    </main>
  );
}
