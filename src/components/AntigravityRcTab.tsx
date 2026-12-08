import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Send,
  Square,
  Sparkles,
  Settings2,
  ClipboardPaste,
  RotateCcw,
  Check,
  Copy,
  Wrench,
  Music2,
  Globe,
  KeyRound,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  BrainCircuit,
  Plus,
  X,
  MessageSquare,
} from 'lucide-react';
import { AiEngineId, IslandSettings, LocalAiProbe, MediaInfo } from '../types';
import {
  cancelActiveAiStream,
  ChatMessage,
  closeAiThread,
  createAiThread,
  resetAiChat,
  setAiMessages,
  startAiStream,
  switchAiThread,
  useAiStore,
} from '../utils/aiStore';

interface EngineDef {
  id: AiEngineId;
  label: string;
  badge: string;
  accent: string;
}

const ENGINES: EngineDef[] = [
  { id: 'claude', label: 'Claude Opus 5', badge: 'Авто · Без ключей', accent: '#f59e0b' },
  { id: 'deepseek', label: 'DeepSeek V4.1', badge: 'Авто · Бесплатно', accent: '#38bdf8' },
  { id: 'antigravity', label: 'Antigravity Agent', badge: 'AGY SDK + Tools', accent: '#c084fc' },
  { id: 'gpt', label: 'ChatGPT (OpenAI)', badge: 'API Key', accent: '#10a37f' },
  { id: 'gemini', label: 'Google Gemini 2.5', badge: 'API Key', accent: '#60a5fa' },
  { id: 'ollama', label: 'Ollama / LM Studio', badge: 'Локально на ПК', accent: '#30d158' },
];

interface AntigravityRcTabProps {
  settings: IslandSettings;
  latestClipboard: string;
  currentMedia: MediaInfo | null;
  seedDemoState?: 'chat' | 'picker' | null;
  externalDraft?: { id: number; text: string } | null;
  onConsumeExternalDraft?: () => void;
  onConsumeSeedDemo?: () => void;
  onUpdateSettings: (patch: Partial<IslandSettings>) => void;
  onCopyText: (txt: string) => void;
}

const FormattedContent: React.FC<{ text: string; onCopyCode: (code: string) => void }> = ({ text, onCopyCode }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const segments = useMemo(() => {
    const parts: Array<{ type: 'text' | 'code'; content: string; lang?: string }> = [];
    const regex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        const chunk = text.slice(lastIndex, match.index).trim();
        if (chunk) parts.push({ type: 'text', content: chunk });
      }
      parts.push({ type: 'code', lang: match[1] || 'code', content: match[2].trimEnd() });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < text.length) {
      const rest = text.slice(lastIndex).trim();
      if (rest) parts.push({ type: 'text', content: rest });
    }
    return parts;
  }, [text]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, width: '100%' }}>
      {segments.map((seg, i) => {
        if (seg.type === 'code') {
          return (
            <div
              key={i}
              style={{
                width: '100%',
                minWidth: 0,
                background: 'rgba(0, 0, 0, 0.52)',
                border: '0.5px solid rgba(255,255,255,0.12)',
                borderRadius: 9,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '3.5px 8px',
                  background: 'rgba(255,255,255,0.05)',
                  borderBottom: '0.5px solid rgba(255,255,255,0.07)',
                  fontSize: 9.5,
                  color: 'var(--text-muted)',
                }}
              >
                <span style={{ fontWeight: 600, textTransform: 'lowercase' }}>{seg.lang}</span>
                <button
                  onClick={() => {
                    onCopyCode(seg.content);
                    setCopiedIdx(i);
                    setTimeout(() => setCopiedIdx(null), 1200);
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: copiedIdx === i ? 'var(--ios-green)' : 'rgba(255,255,255,0.72)',
                    fontSize: 9.5,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                  }}
                >
                  {copiedIdx === i ? <Check size={10} /> : <Copy size={10} />}
                  {copiedIdx === i ? 'Скопировано' : 'Код'}
                </button>
              </div>
              <pre
                className="selectable-text"
                style={{
                  margin: 0,
                  padding: '6px 9px',
                  fontSize: 10.5,
                  lineHeight: 1.42,
                  fontFamily: 'Consolas, "Cascadia Code", monospace',
                  color: '#e2e8f0',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  overflowWrap: 'anywhere',
                }}
              >
                {seg.content}
              </pre>
            </div>
          );
        }

        const tokens = seg.content.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
        return (
          <div
            key={i}
            className="selectable-text"
            style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflowWrap: 'anywhere', minWidth: 0 }}
          >
            {tokens.map((tok, j) => {
              if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
                return (
                  <code
                    key={j}
                    style={{
                      background: 'rgba(255,255,255,0.11)',
                      padding: '1px 4.5px',
                      borderRadius: 4,
                      fontFamily: 'Consolas, monospace',
                      fontSize: '0.92em',
                      color: '#bae6fd',
                    }}
                  >
                    {tok.slice(1, -1)}
                  </code>
                );
              }
              if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
                return (
                  <strong key={j} style={{ fontWeight: 680, color: '#fff' }}>
                    {tok.slice(2, -2)}
                  </strong>
                );
              }
              return <React.Fragment key={j}>{tok}</React.Fragment>;
            })}
          </div>
        );
      })}
    </div>
  );
};

export const AntigravityRcTab: React.FC<AntigravityRcTabProps> = ({
  settings,
  latestClipboard,
  currentMedia,
  seedDemoState,
  externalDraft,
  onConsumeExternalDraft,
  onConsumeSeedDemo,
  onUpdateSettings,
  onCopyText,
}) => {
  const [probe, setProbe] = useState<LocalAiProbe>({
    claudeCli: false,
    opencodeCli: false,
    antigravitySdk: false,
    ollama: { online: false, models: [] },
    lmstudio: { online: false, models: [] },
  });

  const { threads, activeThreadId, messages, streamingId } = useAiStore();
  const [prompt, setPrompt] = useState('');
  const [panelMode, setPanelMode] = useState<'none' | 'picker' | 'keys'>('none');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedFullChat, setCopiedFullChat] = useState(false);

  const triggerCopy = useCallback(
    (txt: string) => {
      try {
        navigator.clipboard?.writeText(txt).catch(() => {});
      } catch {}
      onCopyText(txt);
    },
    [onCopyText]
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabsScrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [tabOverflow, setTabOverflow] = useState({ left: false, right: false });

  const syncTabOverflow = useCallback(() => {
    const el = tabsScrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setTabOverflow({
      left: el.scrollLeft > 3,
      right: maxScroll - el.scrollLeft > 3,
    });
  }, []);

  useEffect(() => {
    syncTabOverflow();
    const el = tabsScrollRef.current;
    if (!el) return;
    const activeChip = el.querySelector<HTMLElement>('[data-active-tab="true"]');
    activeChip?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    const t = window.setTimeout(syncTabOverflow, 180);
    return () => window.clearTimeout(t);
  }, [threads.length, activeThreadId, syncTabOverflow]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onUpdateSettingsRef = useRef(onUpdateSettings);
  onUpdateSettingsRef.current = onUpdateSettings;

  const refreshProbe = useCallback(() => {
    window.islandAPI
      ?.probeLocalAi()
      .then((res) => {
        setProbe(res);
        if (!settingsRef.current.aiEngine) {
          if (res.claudeCli) onUpdateSettingsRef.current({ aiEngine: 'claude' });
          else if (res.opencodeCli) onUpdateSettingsRef.current({ aiEngine: 'deepseek' });
        }
      })
      .catch(() => {});
  }, []);

  // Run probe & focus cleanly
  useEffect(() => {
    refreshProbe();
    const probeTimer = window.setInterval(refreshProbe, 20_000);
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => {
      window.clearInterval(probeTimer);
      window.clearTimeout(focusTimer);
    };
  }, [refreshProbe]);

  // Intercept Escape whenever engine picker or API keys drawer is open (even if focus is on button/input)
  useEffect(() => {
    if (panelMode === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPanelMode('none');
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [panelMode]);

  // Auto-resize textarea smoothly up to 4 lines
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(78, Math.max(20, el.scrollHeight))}px`;
  }, [prompt]);

  // Push external snippet (from Clipboard or Drop Shelf) directly into AI composer once
  const consumedDraftIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!externalDraft || !externalDraft.text || consumedDraftIdRef.current === externalDraft.id) return;
    consumedDraftIdRef.current = externalDraft.id;
    setPanelMode('none');
    setPrompt(externalDraft.text);
    onConsumeExternalDraft?.();
    window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, 60);
  }, [externalDraft, onConsumeExternalDraft]);

  // Automated screenshot verification helper (consumes once)
  useEffect(() => {
    if (!seedDemoState) return;
    if (seedDemoState === 'picker') {
      setAiMessages([]);
      setPanelMode('picker');
    } else if (seedDemoState === 'chat') {
      setPanelMode('none');
      setAiMessages([
        {
          id: 'd0',
          role: 'user',
          content: 'Какие процессы сейчас нагружают систему?',
        },
        {
          id: 'd0a',
          role: 'assistant',
          engineLabel: 'Claude Opus 5',
          content: 'Сейчас активны браузер и фоновые службы Windows, нагрузка в норме.',
        },
        {
          id: 'd1',
          role: 'user',
          content: 'Проверь загрузку ПК и дай однострочник PowerShell для топ-3 процессов по RAM',
        },
        {
          id: 'd2',
          role: 'assistant',
          engineLabel: 'Claude Opus 5',
          tools: ['Bash'],
          content:
            'Система работает плавно. Компактный однострочник:\n```powershell\nGet-Process | Sort WorkingSet64 -Desc | Select -First 3 Name, @{N="MB";E={[int]($_.WS/1MB)}}\n```',
        },
      ]);
      requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      });
    }
    onConsumeSeedDemo?.();
  }, [seedDemoState, onConsumeSeedDemo]);

  // Auto-scroll to bottom cleanly on incoming stream updates
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 96) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const activeEngine: AiEngineId = settings.aiEngine || (probe.claudeCli ? 'claude' : 'deepseek');
  const activeEngineDef = ENGINES.find((x) => x.id === activeEngine) || ENGINES[0];

  const isEngineReady = useCallback(
    (id: AiEngineId): boolean => {
      const dsKey = (settings.deepseekApiKey || '').trim();
      const oaKey = (settings.openaiApiKey || '').trim();
      const gmKey = (settings.geminiApiKey || '').trim();
      switch (id) {
        case 'claude':
          return probe.claudeCli;
        case 'deepseek':
          return probe.opencodeCli || !!dsKey;
        case 'antigravity':
          return (probe.antigravitySdk && !!(gmKey || oaKey)) || probe.claudeCli || probe.opencodeCli;
        case 'gpt':
          return !!oaKey;
        case 'gemini':
          return !!gmKey;
        case 'ollama':
          return probe.ollama.online || probe.lmstudio.online;
      }
    },
    [probe, settings.deepseekApiKey, settings.geminiApiKey, settings.openaiApiKey]
  );

  const resolveDispatch = (): {
    backend: string;
    label: string;
    apiKey: string;
    model: string;
    needsKey?: boolean;
  } => {
    const dsKey = (settings.deepseekApiKey || '').trim();
    const oaKey = (settings.openaiApiKey || '').trim();
    const gmKey = (settings.geminiApiKey || '').trim();
    const customM = (settings.customModel || '').trim();

    if (activeEngine === 'claude') {
      return { backend: 'claude-cli', label: 'Claude Opus 5', apiKey: '', model: '' };
    }
    if (activeEngine === 'deepseek') {
      if (probe.opencodeCli && !dsKey) {
        return {
          backend: 'opencode-cli',
          label: 'DeepSeek V4.1',
          apiKey: '',
          model: customM.startsWith('opencode/') ? customM : 'opencode/deepseek-v4.1-flash-free',
        };
      }
      return {
        backend: 'deepseek',
        label: 'DeepSeek API',
        apiKey: dsKey,
        model: customM && customM.includes('deepseek') ? customM : 'deepseek-chat',
        needsKey: !dsKey,
      };
    }
    if (activeEngine === 'antigravity') {
      const key = gmKey || oaKey;
      if (key && probe.antigravitySdk) {
        return {
          backend: 'antigravity-sdk',
          label: 'Antigravity SDK',
          apiKey: key,
          model: customM,
        };
      }
      if (probe.claudeCli) {
        return { backend: 'claude-cli', label: 'Antigravity · Local', apiKey: '', model: '' };
      }
      if (probe.opencodeCli) {
        return {
          backend: 'opencode-cli',
          label: 'Antigravity · DeepSeek',
          apiKey: '',
          model: 'opencode/deepseek-v4.1-flash-free',
        };
      }
      return { backend: 'gemini', label: 'Antigravity SDK', apiKey: gmKey, model: '', needsKey: true };
    }
    if (activeEngine === 'gpt') {
      return {
        backend: 'openai',
        label: 'ChatGPT',
        apiKey: oaKey,
        model: customM && !customM.includes('gemini') && !customM.includes('deepseek') ? customM : 'gpt-4o-mini',
        needsKey: !oaKey,
      };
    }
    if (activeEngine === 'gemini') {
      return {
        backend: 'gemini',
        label: 'Gemini 2.5',
        apiKey: gmKey,
        model: customM && customM.includes('gemini') ? customM : 'gemini-2.5-flash',
        needsKey: !gmKey,
      };
    }
    if (probe.lmstudio.online && !probe.ollama.online) {
      return {
        backend: 'lmstudio',
        label: 'LM Studio',
        apiKey: '',
        model: customM || probe.lmstudio.models[0] || 'local-model',
      };
    }
    return {
      backend: 'ollama',
      label: 'Ollama',
      apiKey: '',
      model: customM || probe.ollama.models[0] || 'llama3.2',
    };
  };

  const handleSend = (overrideText?: string) => {
    const text = (overrideText ?? prompt).trim();
    if (!text || streamingId) return;

    const dispatch = resolveDispatch();
    if (dispatch.needsKey) {
      setPanelMode('keys');
      return;
    }

    setPanelMode('none');
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', content: text };
    const reqId = `a-${Date.now()}`;
    const assistantMsg: ChatMessage = {
      id: reqId,
      role: 'assistant',
      content: '',
      engineLabel: dispatch.label,
      tools: [],
    };

    setPrompt('');
    startAiStream({
      requestId: reqId,
      engine: activeEngine,
      userMsg,
      assistantMsg,
      prompt: text,
      backend: dispatch.backend,
      apiKey: dispatch.apiKey,
      model: dispatch.model,
    });

    requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    });
  };

  const handleStop = () => {
    cancelActiveAiStream();
  };

  const handleNewChat = () => {
    resetAiChat(activeEngine);
    setPanelMode('none');
    inputRef.current?.focus();
  };

  const hasHistory = messages.length > 0;
  const activeReady = isEngineReady(activeEngine);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7, paddingTop: 1, minWidth: 0, width: '100%' }}>
      {/* Clean Subheader: Sleek Model Selector Pill + Quick Actions */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <button
          onClick={() => setPanelMode((m) => (m === 'picker' ? 'none' : 'picker'))}
          style={{
            height: 25,
            padding: '0 10px',
            borderRadius: 999,
            border: '0.5px solid rgba(255,255,255,0.13)',
            background: panelMode === 'picker' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.065)',
            color: '#fff',
            fontSize: 11,
            fontWeight: 620,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: 'pointer',
            transition: 'background 0.15s ease',
          }}
          title="Выбрать ИИ-движок"
        >
          <span
            style={{
              width: 6.5,
              height: 6.5,
              borderRadius: '50%',
              background: activeReady ? 'var(--ios-green)' : 'var(--ios-orange)',
              boxShadow: activeReady ? '0 0 6px var(--ios-green)' : 'none',
            }}
          />
          <span>{activeEngineDef.label}</span>
          <ChevronDown
            size={12}
            style={{
              opacity: 0.65,
              transform: panelMode === 'picker' ? 'rotate(180deg)' : 'none',
              transition: 'transform 0.16s ease',
            }}
          />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {latestClipboard && (
            <button
              className="glass-btn"
              style={{ height: 24, padding: '0 8px', fontSize: 10, gap: 3.5 }}
              title="Вставить или разобрать скопированный буфер обмена"
              onClick={() => {
                if (hasHistory) {
                  setPrompt((p) => (p ? `${p}\n${latestClipboard.slice(0, 700)}` : latestClipboard.slice(0, 700)));
                  inputRef.current?.focus();
                } else {
                  handleSend(`Разбери это из буфера обмена:\n\n${latestClipboard.slice(0, 1400)}`);
                }
              }}
            >
              <ClipboardPaste size={10.5} color="#38bdf8" />
              <span>Буфер</span>
            </button>
          )}

          {hasHistory && (
            <button
              className="glass-btn"
              style={{
                height: 24,
                padding: '0 7.5px',
                fontSize: 10,
                gap: 3.5,
                color: copiedFullChat ? 'var(--ios-green)' : undefined,
              }}
              title="Скопировать весь текущий диалог"
              onClick={() => {
                const fullTxt = messages
                  .filter((m) => m.content.trim())
                  .map((m) => `${m.role === 'user' ? 'Вы' : m.engineLabel || 'ИИ'}:\n${m.content}`)
                  .join('\n\n');
                if (fullTxt) {
                  triggerCopy(fullTxt);
                  setCopiedFullChat(true);
                  setTimeout(() => setCopiedFullChat(false), 1300);
                }
              }}
            >
              {copiedFullChat ? <Check size={10.5} /> : <Copy size={10.5} />}
              <span>{copiedFullChat ? 'Готово' : 'Копия'}</span>
            </button>
          )}

          {hasHistory && (
            <button
              className="glass-btn"
              style={{ height: 24, padding: '0 7.5px', fontSize: 10, gap: 3.5 }}
              title="Очистить текущую вкладку чата"
              onClick={handleNewChat}
            >
              <RotateCcw size={10.5} />
              <span>Очист.</span>
            </button>
          )}

          <button
            className={`glass-btn ${panelMode === 'keys' ? 'active' : ''}`}
            style={{ width: 24, height: 24 }}
            title="Настройки API-ключей (GPT / Gemini / AGY SDK)"
            onClick={() => setPanelMode((m) => (m === 'keys' ? 'none' : 'keys'))}
          >
            <Settings2 size={11.5} />
          </button>
        </div>
      </div>

      {/* Multi-Chat Safari/Arc Pill Tab Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          width: '100%',
          minWidth: 0,
        }}
      >
        {tabOverflow.left && (
          <button
            className="glass-btn"
            onClick={() => {
              tabsScrollRef.current?.scrollBy({ left: -140, behavior: 'smooth' });
              window.setTimeout(syncTabOverflow, 180);
            }}
            title="Листать чаты влево"
            style={{
              width: 21,
              height: 23,
              borderRadius: 999,
              padding: 0,
              flexShrink: 0,
            }}
          >
            <ChevronLeft size={11.5} />
          </button>
        )}

        <div
          ref={tabsScrollRef}
          onScroll={syncTabOverflow}
          onWheel={(e) => {
            const el = tabsScrollRef.current;
            if (!el) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              e.preventDefault();
              el.scrollLeft += e.deltaY;
              syncTabOverflow();
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            flex: 1,
            minWidth: 0,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            paddingBottom: 1,
          }}
        >
          {threads.map((th) => {
            const isAct = th.id === activeThreadId;
            const isBusy = !!th.streamingId;
            return (
              <div
                key={th.id}
                data-active-tab={isAct ? 'true' : undefined}
                onClick={() => {
                  switchAiThread(th.id);
                  setPanelMode('none');
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  height: 23,
                  padding: threads.length > 1 ? '0 6px 0 8.5px' : '0 9px',
                  borderRadius: 999,
                  background: isAct
                    ? 'linear-gradient(135deg, rgba(139,92,246,0.28), rgba(56,189,248,0.18))'
                    : 'rgba(255,255,255,0.05)',
                  border: isAct
                    ? '0.5px solid rgba(167,139,250,0.45)'
                    : '0.5px solid rgba(255,255,255,0.09)',
                  color: isAct ? '#fff' : 'var(--text-secondary)',
                  fontSize: 10,
                  fontWeight: isAct ? 620 : 540,
                  cursor: 'pointer',
                  flexShrink: 0,
                  maxWidth: 136,
                  transition: 'all 0.15s ease',
                }}
                title={th.title}
              >
                {isBusy ? (
                  <span
                    style={{
                      width: 5.5,
                      height: 5.5,
                      borderRadius: '50%',
                      background: '#38bdf8',
                      boxShadow: '0 0 6px #38bdf8',
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <MessageSquare size={9.5} style={{ opacity: isAct ? 0.9 : 0.55, flexShrink: 0 }} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {th.title}
                </span>
                {threads.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeAiThread(th.id);
                    }}
                    title="Закрыть вкладку чата"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'rgba(255,255,255,0.5)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      padding: 0,
                      flexShrink: 0,
                    }}
                  >
                    <X size={9.5} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {tabOverflow.right && (
          <button
            className="glass-btn"
            onClick={() => {
              tabsScrollRef.current?.scrollBy({ left: 140, behavior: 'smooth' });
              window.setTimeout(syncTabOverflow, 180);
            }}
            title="Листать чаты вправо"
            style={{
              width: 21,
              height: 23,
              borderRadius: 999,
              padding: 0,
              flexShrink: 0,
            }}
          >
            <ChevronRight size={11.5} />
          </button>
        )}

        <button
          onClick={() => {
            createAiThread();
            setPanelMode('none');
            setPrompt('');
            window.setTimeout(() => {
              const el = tabsScrollRef.current;
              if (el) {
                el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
                syncTabOverflow();
              }
              inputRef.current?.focus({ preventScroll: true });
            }, 40);
          }}
          title="Новая вкладка чата"
          className="glass-btn"
          style={{
            height: 23,
            padding: '0 7.5px',
            borderRadius: 999,
            fontSize: 10,
            gap: 3,
            flexShrink: 0,
          }}
        >
          <Plus size={10.5} color="#c084fc" />
          <span>Чат</span>
        </button>
      </div>

      {/* Model Picker 2x3 Glass Grid */}
      {panelMode === 'picker' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 5,
            padding: 6,
            borderRadius: 13,
            background: 'rgba(255,255,255,0.045)',
            border: '0.5px solid rgba(255,255,255,0.1)',
          }}
        >
          {ENGINES.map((eng) => {
            const isSel = activeEngine === eng.id;
            const ready = isEngineReady(eng.id);
            return (
              <button
                key={eng.id}
                onClick={() => {
                  onUpdateSettings({ aiEngine: eng.id });
                  setPanelMode('none');
                  inputRef.current?.focus();
                }}
                style={{
                  border: isSel ? `1px solid ${eng.accent}88` : '0.5px solid rgba(255,255,255,0.08)',
                  background: isSel ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.04)',
                  borderRadius: 10,
                  padding: '6px 8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  cursor: 'pointer',
                  textAlign: 'left',
                  color: '#fff',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11, fontWeight: 640, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {eng.label}
                  </div>
                  <div style={{ fontSize: 9.5, color: ready ? '#86efac' : 'var(--text-muted)' }}>
                    {ready ? eng.badge : eng.id === 'ollama' ? 'Запусти Ollama на ПК' : 'Укажи ключ в ⚙'}
                  </div>
                </div>
                <span
                  style={{
                    width: 6.5,
                    height: 6.5,
                    borderRadius: '50%',
                    background: ready ? 'var(--ios-green)' : 'rgba(255,255,255,0.2)',
                    flexShrink: 0,
                  }}
                />
              </button>
            );
          })}
        </div>
      )}

      {/* API Keys Panel */}
      {panelMode === 'keys' && (
        <div
          style={{
            background: 'rgba(255,255,255,0.05)',
            border: '0.5px solid rgba(255,255,255,0.11)',
            borderRadius: 13,
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 10.5, fontWeight: 650, color: '#fff', display: 'flex', alignItems: 'center', gap: 5 }}>
              <KeyRound size={11} color="#38bdf8" />
              Опциональные ключи (Claude и DeepSeek работают сразу)
            </span>
            <button
              onClick={() => setPanelMode('none')}
              style={{
                border: 'none',
                background: 'rgba(255,255,255,0.15)',
                color: '#fff',
                borderRadius: 99,
                padding: '2px 8px',
                fontSize: 10,
                cursor: 'pointer',
              }}
            >
              ОК
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
            <input
              type="password"
              value={settings.openaiApiKey || ''}
              onChange={(e) => onUpdateSettings({ openaiApiKey: e.target.value })}
              onMouseDown={() => window.islandAPI?.focusWindow()}
              placeholder="OpenAI Key (sk-...)"
              style={{
                minWidth: 0,
                height: 26,
                borderRadius: 8,
                border: '0.5px solid rgba(255,255,255,0.14)',
                background: 'rgba(0,0,0,0.38)',
                color: '#fff',
                fontSize: 10.5,
                padding: '0 8px',
                outline: 'none',
                userSelect: 'text',
              }}
            />
            <input
              type="password"
              value={settings.geminiApiKey || ''}
              onChange={(e) => onUpdateSettings({ geminiApiKey: e.target.value })}
              onMouseDown={() => window.islandAPI?.focusWindow()}
              placeholder="Gemini / AGY Key (AIza...)"
              style={{
                minWidth: 0,
                height: 26,
                borderRadius: 8,
                border: '0.5px solid rgba(255,255,255,0.14)',
                background: 'rgba(0,0,0,0.38)',
                color: '#fff',
                fontSize: 10.5,
                padding: '0 8px',
                outline: 'none',
                userSelect: 'text',
              }}
            />
            <input
              type="password"
              value={settings.deepseekApiKey || ''}
              onChange={(e) => onUpdateSettings({ deepseekApiKey: e.target.value })}
              onMouseDown={() => window.islandAPI?.focusWindow()}
              placeholder="DeepSeek API Key (опционально)"
              style={{
                minWidth: 0,
                height: 26,
                borderRadius: 8,
                border: '0.5px solid rgba(255,255,255,0.14)',
                background: 'rgba(0,0,0,0.38)',
                color: '#fff',
                fontSize: 10.5,
                padding: '0 8px',
                outline: 'none',
                userSelect: 'text',
              }}
            />
            <input
              type="text"
              value={settings.customModel || ''}
              onChange={(e) => onUpdateSettings({ customModel: e.target.value })}
              onMouseDown={() => window.islandAPI?.focusWindow()}
              placeholder="Модель (напр. gpt-4o / llama3.2)"
              style={{
                minWidth: 0,
                height: 26,
                borderRadius: 8,
                border: '0.5px solid rgba(255,255,255,0.14)',
                background: 'rgba(0,0,0,0.38)',
                color: '#fff',
                fontSize: 10.5,
                padding: '0 8px',
                outline: 'none',
                userSelect: 'text',
              }}
            />
          </div>
        </div>
      )}

      {/* Conversation Stream */}
      {hasHistory && panelMode === 'none' && (
        <div
          ref={scrollRef}
          className="sleek-scroll"
          style={{
            maxHeight: 246,
            minHeight: 72,
            width: '100%',
            minWidth: 0,
            overflowX: 'hidden',
            scrollbarGutter: 'stable',
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
            padding: '2px 2px 2px 0',
          }}
        >
          {messages.map((m) => (
            <div
              key={m.id}
              className="selectable-text"
              onMouseDown={() => window.islandAPI?.focusWindow()}
              style={{
                flexShrink: 0,
                alignSelf: m.role === 'user' ? 'flex-end' : 'stretch',
                width: m.role === 'assistant' ? '100%' : 'fit-content',
                maxWidth: m.role === 'user' ? '85%' : '100%',
                minWidth: 0,
                boxSizing: 'border-box',
                overflowWrap: 'anywhere',
                wordBreak: 'break-word',
                padding: '7.5px 10.5px',
                borderRadius: m.role === 'user' ? '14px 14px 4px 14px' : '13px',
                background: m.error
                  ? 'rgba(255, 69, 58, 0.14)'
                  : m.role === 'user'
                  ? 'linear-gradient(135deg, rgba(99, 102, 241, 0.92), rgba(139, 92, 246, 0.92))'
                  : 'rgba(255, 255, 255, 0.06)',
                border: m.error
                  ? '0.5px solid rgba(255, 69, 58, 0.32)'
                  : m.role === 'user'
                  ? 'none'
                  : '0.5px solid rgba(255, 255, 255, 0.1)',
                fontSize: 11.5,
                lineHeight: 1.42,
                color: '#f8fafc',
              }}
            >
              {m.role === 'assistant' ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    marginBottom: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minWidth: 0 }}>
                    {m.engineLabel && (
                      <span style={{ fontSize: 9.5, fontWeight: 650, color: '#a5b4fc' }}>{m.engineLabel}</span>
                    )}
                    {m.tools?.map((tName) => (
                      <span
                        key={tName}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          fontSize: 9,
                          fontWeight: 600,
                          padding: '1px 5.5px',
                          borderRadius: 999,
                          background: 'rgba(56, 189, 248, 0.16)',
                          color: '#7dd3fc',
                        }}
                      >
                        <Wrench size={8.5} />
                        {tName}
                      </span>
                    ))}
                  </div>

                  {m.content && streamingId !== m.id && (
                    <button
                      onClick={() => {
                        triggerCopy(m.content);
                        setCopiedId(m.id);
                        setTimeout(() => setCopiedId(null), 1300);
                      }}
                      title="Скопировать весь ответ"
                      style={{
                        border: 'none',
                        background: copiedId === m.id ? 'rgba(48, 209, 88, 0.18)' : 'rgba(255,255,255,0.08)',
                        color: copiedId === m.id ? 'var(--ios-green)' : 'rgba(255,255,255,0.78)',
                        borderRadius: 999,
                        fontSize: 9.5,
                        fontWeight: 580,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3.5,
                        padding: '2px 7px',
                        flexShrink: 0,
                      }}
                    >
                      {copiedId === m.id ? <Check size={10} /> : <Copy size={10} />}
                      <span>{copiedId === m.id ? 'Скопировано' : 'Копировать'}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 }}>
                  <div className="selectable-text" style={{ flex: 1, minWidth: 0 }}>
                    <FormattedContent text={m.content} onCopyCode={triggerCopy} />
                  </div>
                  <button
                    onClick={() => {
                      triggerCopy(m.content);
                      setCopiedId(m.id);
                      setTimeout(() => setCopiedId(null), 1200);
                    }}
                    title="Скопировать сообщение"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: copiedId === m.id ? '#86efac' : 'rgba(255,255,255,0.6)',
                      cursor: 'pointer',
                      padding: '1px 0 0 2px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {copiedId === m.id ? <Check size={10.5} /> : <Copy size={10.5} />}
                  </button>
                </div>
              )}

              {m.role === 'assistant' &&
                (m.content ? (
                  <FormattedContent text={m.content} onCopyCode={triggerCopy} />
                ) : streamingId === m.id ? (
                  <motion.div
                    animate={{ opacity: [0.45, 1, 0.45] }}
                    transition={{ duration: 1.3, repeat: Infinity }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 10.5,
                      color: '#cbd5e1',
                      minWidth: 0,
                    }}
                  >
                    <BrainCircuit size={12} color="#c084fc" style={{ flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {m.thinking ? m.thinking : 'Думаю над ответом...'}
                    </span>
                  </motion.div>
                ) : null)}
            </div>
          ))}
        </div>
      )}

      {/* Quick Prompt Starters when empty */}
      {!hasHistory && panelMode === 'none' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          {currentMedia && (
            <button
              className="glass-btn"
              style={{ height: 22, padding: '0 8.5px', fontSize: 10, gap: 4 }}
              onClick={() =>
                handleSend(`Расскажи короткий факт про трек «${currentMedia.title}» — ${currentMedia.artist}`)
              }
            >
              <Music2 size={10} color="#ec4899" />О треке
            </button>
          )}
          <button
            className="glass-btn"
            style={{ height: 22, padding: '0 8.5px', fontSize: 10, gap: 4 }}
            onClick={() => handleSend('Дай краткую сводку главных техно-новостей за сегодня в 3 пунктах')}
          >
            <Globe size={10} color="#a855f7" />
            Сводка из сети
          </button>
          <button
            className="glass-btn"
            style={{ height: 22, padding: '0 8.5px', fontSize: 10, gap: 4 }}
            onClick={() => handleSend('Проверь топ-3 самых тяжёлых процесса на моём ПК прямо сейчас')}
          >
            <Sparkles size={10} color="#38bdf8" />
            Анализ ПК
          </button>
        </div>
      )}

      {/* Auto-growing Multiline Prompt Bar */}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, width: '100%', minWidth: 0 }}>
        <div
          onMouseDown={() => {
            window.islandAPI?.focusWindow();
          }}
          onClick={() => inputRef.current?.focus()}
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            minHeight: 32,
            borderRadius: 16,
            background: 'rgba(255, 255, 255, 0.075)',
            border: '0.5px solid rgba(255, 255, 255, 0.15)',
            padding: '5px 12px',
            gap: 7,
            cursor: 'text',
          }}
        >
          <Sparkles size={12} color="#c084fc" style={{ flexShrink: 0 }} />
          <textarea
            ref={inputRef}
            rows={1}
            value={prompt}
            onMouseDown={() => window.islandAPI?.focusWindow()}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && panelMode !== 'none') {
                e.preventDefault();
                setPanelMode('none');
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={`Напиши запрос в ${activeEngineDef.label}...`}
            className="sleek-scroll"
            style={{
              flex: 1,
              minWidth: 0,
              border: 'none',
              background: 'transparent',
              color: '#fff',
              fontSize: 11.5,
              lineHeight: '20px',
              fontFamily: 'inherit',
              outline: 'none',
              resize: 'none',
              maxHeight: 78,
              userSelect: 'text',
            }}
          />
        </div>

        {streamingId ? (
          <button
            className="glass-btn"
            onClick={handleStop}
            title="Остановить генерацию"
            style={{
              width: 32,
              height: 32,
              background: 'rgba(255, 69, 58, 0.24)',
              color: '#ff6961',
            }}
          >
            <Square size={11.5} fill="currentColor" />
          </button>
        ) : (
          <button
            className="glass-btn"
            onClick={() => handleSend()}
            title="Отправить (Enter · Shift+Enter перенос)"
            style={{
              width: 32,
              height: 32,
              background: prompt.trim()
                ? 'linear-gradient(135deg, #8b5cf6, #38bdf8)'
                : 'rgba(255, 255, 255, 0.09)',
              color: '#fff',
              boxShadow: prompt.trim() ? '0 3px 12px rgba(139,92,246,0.4)' : 'none',
            }}
          >
            <Send size={13} />
          </button>
        )}
      </div>
    </div>
  );
};
