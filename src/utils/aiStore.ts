import { useSyncExternalStore } from 'react';
import { AiEngineId } from '../types';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  engineLabel?: string;
  tools?: string[];
  error?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  streamingId: string | null;
  sessionIds: Partial<Record<AiEngineId, string>>;
  updatedAt: number;
}

export interface AiStoreState {
  threads: ChatThread[];
  activeThreadId: string;
  messages: ChatMessage[];
  streamingId: string | null;
}

const STORAGE_KEY = 'aether_ai_threads_v2';

function makeEmptyThread(indexHint = 1): ChatThread {
  return {
    id: `th-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: indexHint === 1 ? 'Чат 1' : `Чат ${indexHint}`,
    messages: [],
    streamingId: null,
    sessionIds: {},
    updatedAt: Date.now(),
  };
}

function loadInitialThreads(): { threads: ChatThread[]; activeThreadId: string } {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { threads?: ChatThread[]; activeThreadId?: string };
        if (Array.isArray(parsed.threads) && parsed.threads.length > 0) {
          const sanitized = parsed.threads.slice(0, 12).map((t, idx) => ({
            id: t.id || `th-restored-${idx}`,
            title: t.title || `Чат ${idx + 1}`,
            messages: Array.isArray(t.messages) ? t.messages.slice(-40) : [],
            streamingId: null,
            sessionIds: t.sessionIds || {},
            updatedAt: t.updatedAt || Date.now(),
          }));
          const active =
            sanitized.find((t) => t.id === parsed.activeThreadId)?.id || sanitized[0].id;
          return { threads: sanitized, activeThreadId: active };
        }
      }
    } catch {}
  }
  const first = makeEmptyThread(1);
  return { threads: [first], activeThreadId: first.id };
}

function buildSnapshot(threads: ChatThread[], activeThreadId: string): AiStoreState {
  const active = threads.find((t) => t.id === activeThreadId) || threads[0];
  return {
    threads,
    activeThreadId: active.id,
    messages: active.messages,
    streamingId: active.streamingId,
  };
}

const boot = loadInitialThreads();
let state: AiStoreState = buildSnapshot(boot.threads, boot.activeThreadId);

const requestRouteMap = new Map<string, { threadId: string; engine: AiEngineId }>();
const cancelledRequestIds = new Set<string>();
const listeners = new Set<() => void>();
let listenerInitialized = false;
let persistTimer: number | null = null;

function schedulePersist() {
  if (typeof window === 'undefined') return;
  if (persistTimer) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      const serializable = {
        activeThreadId: state.activeThreadId,
        threads: state.threads.slice(0, 12).map((t) => ({
          ...t,
          streamingId: null,
          messages: t.messages.slice(-40),
        })),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch {}
  }, 280);
}

function updateThreads(nextThreads: ChatThread[], nextActiveId?: string, persist = true) {
  const safeThreads = nextThreads.length > 0 ? nextThreads : [makeEmptyThread(1)];
  const targetActive =
    safeThreads.find((t) => t.id === (nextActiveId ?? state.activeThreadId))?.id ||
    safeThreads[0].id;
  state = buildSnapshot(safeThreads, targetActive);
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
  if (persist) schedulePersist();
}

function deriveTitleFromPrompt(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Новый чат';
  return clean.length > 18 ? `${clean.slice(0, 18)}…` : clean;
}

export function initAiStreamListener() {
  if (listenerInitialized) return;
  const api = window.islandAPI;
  if (!api) return;
  listenerInitialized = true;

  api.onAiStreamChunk(
    ({ requestId, delta, thinking, tool, sessionId, resetSession, done, error, cancelled }) => {
      const route = requestRouteMap.get(requestId);
      const targetThreadId =
        route?.threadId ||
        state.threads.find((t) => t.messages.some((m) => m.id === requestId))?.id;
      if (!targetThreadId) return;

      const isCancelled = !!cancelled || cancelledRequestIds.has(requestId);

      const nextThreads = state.threads.map((th) => {
        if (th.id !== targetThreadId) return th;

        const nextSessionIds = { ...th.sessionIds };
        if (route?.engine) {
          if (sessionId) nextSessionIds[route.engine] = sessionId;
          if (resetSession) delete nextSessionIds[route.engine];
        }

        const nextMessages = th.messages
          .map((m) => {
            if (m.id !== requestId) return m;
            const nextTools =
              tool && !(m.tools || []).includes(tool) ? [...(m.tools || []), tool] : m.tools;
            const nextThinking = thinking
              ? ((m.thinking || '') + thinking).replace(/\*\*/g, '').trim().slice(-90)
              : m.thinking;

            if (isCancelled) {
              if (done && !m.content.trim()) return null;
              return { ...m, tools: nextTools, thinking: undefined };
            }

            if (error) {
              return {
                ...m,
                tools: nextTools,
                content: m.content ? `${m.content}\n\n⚠ ${error}` : `⚠ ${error}`,
                error: true,
              };
            }

            if (done && !m.content && !delta && !m.error) {
              return {
                ...m,
                tools: nextTools,
                content: '⚠ Ответ пуст — попробуй повторить или переключи модель',
                error: true,
              };
            }

            return {
              ...m,
              thinking: nextThinking,
              tools: nextTools,
              content: delta ? m.content + delta : m.content,
            };
          })
          .filter((m): m is ChatMessage => m !== null);

        let nextStreamingId = th.streamingId;
        if (done && nextStreamingId === requestId) {
          nextStreamingId = null;
        }

        return {
          ...th,
          messages: nextMessages,
          streamingId: nextStreamingId,
          sessionIds: nextSessionIds,
          updatedAt: Date.now(),
        };
      });

      if (done) {
        requestRouteMap.delete(requestId);
        cancelledRequestIds.delete(requestId);
      }

      updateThreads(nextThreads, state.activeThreadId, !!done);
    }
  );
}

export function getAiState(): AiStoreState {
  return state;
}

export function createAiThread(): string {
  const nextIdx = state.threads.length + 1;
  const fresh = makeEmptyThread(nextIdx);
  const nextThreads = [...state.threads, fresh].slice(-12);
  updateThreads(nextThreads, fresh.id);
  return fresh.id;
}

export function switchAiThread(threadId: string) {
  if (state.activeThreadId === threadId) return;
  if (!state.threads.some((t) => t.id === threadId)) return;
  updateThreads(state.threads, threadId);
}

export function closeAiThread(threadId: string) {
  const target = state.threads.find((t) => t.id === threadId);
  if (target?.streamingId) {
    cancelledRequestIds.add(target.streamingId);
    window.islandAPI?.cancelAiStream(target.streamingId);
  }
  const remaining = state.threads.filter((t) => t.id !== threadId);
  if (remaining.length === 0) {
    const fresh = makeEmptyThread(1);
    updateThreads([fresh], fresh.id);
    return;
  }
  const nextActive =
    state.activeThreadId === threadId
      ? remaining[remaining.length - 1].id
      : state.activeThreadId;
  updateThreads(remaining, nextActive);
}

export function setAiMessages(updater: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) {
  const nextThreads = state.threads.map((th) => {
    if (th.id !== state.activeThreadId) return th;
    const nextMsgs = typeof updater === 'function' ? updater(th.messages) : updater;
    return { ...th, messages: nextMsgs, updatedAt: Date.now() };
  });
  updateThreads(nextThreads, state.activeThreadId);
}

export function startAiStream(params: {
  requestId: string;
  engine: AiEngineId;
  userMsg: ChatMessage;
  assistantMsg: ChatMessage;
  prompt: string;
  backend: string;
  apiKey?: string;
  model?: string;
  threadId?: string;
}) {
  initAiStreamListener();
  const { requestId, engine, userMsg, assistantMsg, prompt, backend, apiKey, model } = params;
  const targetThreadId = params.threadId || state.activeThreadId;
  const activeThread =
    state.threads.find((t) => t.id === targetThreadId) || state.threads[0];

  requestRouteMap.set(requestId, { threadId: activeThread.id, engine });

  const history = [
    ...activeThread.messages
      .filter((m) => !m.error && m.content.trim().length > 0)
      .slice(-10),
    userMsg,
  ].map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const isFirstPrompt = activeThread.messages.length === 0;
  const nextThreads = state.threads.map((th) => {
    if (th.id !== activeThread.id) return th;
    return {
      ...th,
      title: isFirstPrompt ? deriveTitleFromPrompt(prompt) : th.title,
      messages: [...th.messages, userMsg, assistantMsg],
      streamingId: requestId,
      updatedAt: Date.now(),
    };
  });

  updateThreads(nextThreads, activeThread.id, false);

  window.islandAPI?.streamAiChat({
    requestId,
    prompt,
    messages: [
      {
        role: 'system',
        content:
          'Ты быстрый, умный ассистент внутри Dynamic Island на Windows. Отвечай лаконично и по делу.',
      },
      ...history,
    ],
    backend,
    apiKey,
    model,
    sessionId: activeThread.sessionIds[engine],
  });
}

export function cancelActiveAiStream() {
  const activeThread = state.threads.find((t) => t.id === state.activeThreadId);
  const activeId = activeThread?.streamingId;
  if (!activeId || !activeThread) return;

  cancelledRequestIds.add(activeId);
  window.islandAPI?.cancelAiStream(activeId);

  const nextThreads = state.threads.map((th) => {
    if (th.id !== activeThread.id) return th;
    const nextMessages = th.messages
      .map((m) => {
        if (m.id !== activeId) return m;
        if (!m.content.trim()) return null;
        return { ...m, thinking: undefined };
      })
      .filter((m): m is ChatMessage => m !== null);
    return { ...th, messages: nextMessages, streamingId: null };
  });

  updateThreads(nextThreads, state.activeThreadId);
}

export function resetAiChat(engine: AiEngineId) {
  cancelActiveAiStream();
  const idx = state.threads.findIndex((t) => t.id === state.activeThreadId);
  const nextThreads = state.threads.map((th) => {
    if (th.id !== state.activeThreadId) return th;
    const nextSessions = { ...th.sessionIds };
    delete nextSessions[engine];
    return {
      ...th,
      title: `Чат ${(idx >= 0 ? idx : 0) + 1}`,
      messages: [],
      streamingId: null,
      sessionIds: nextSessions,
      updatedAt: Date.now(),
    };
  });
  updateThreads(nextThreads, state.activeThreadId);
}

function subscribeAiStore(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getAiSnapshot(): AiStoreState {
  return state;
}

export function useAiStore(): AiStoreState {
  return useSyncExternalStore(subscribeAiStore, getAiSnapshot, getAiSnapshot);
}
