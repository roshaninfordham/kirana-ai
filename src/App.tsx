import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BadgeCheck,
  Check,
  ChevronLeft,
  CircleDollarSign,
  Clock3,
  Loader2,
  Mic,
  Minus,
  PackageCheck,
  Plus,
  Radio,
  RefreshCcw,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  Volume2,
  VolumeX,
  Wand2
} from "lucide-react";
import { demoScenarios } from "./data/demo";
import {
  applyDinnerForFriendsPatch,
  approveDemoCart,
  runKiranaSwarm
} from "./lib/agentOrchestrator";
import {
  initialRealAgentSteps,
  isRealAgentEnabled,
  runRemoteAgentStream,
  updateStepStatus
} from "./lib/remoteAgent";
import { speak, stopSpeaking } from "./lib/speech";
import type { AgentRunResult, AgentStep, CartItem, CartState, DemoScenario, Screen } from "./lib/types";
import {
  browserSpeechToText,
  recordVoiceCommand,
  supportsVoiceRecording,
  transcribeVoiceCommand
} from "./lib/voice";

const profile = {
  name: "Alex",
  avatar:
    "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=320&h=320&q=80",
  zip: "10001"
};

const currency = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

const categoryLabel: Record<CartItem["category"], string> = {
  bakery: "Bakery",
  dairy: "Dairy",
  meat: "Meat",
  other: "Other",
  pantry: "Pantry",
  personal_care: "Personal care",
  produce: "Produce",
  household: "Household",
  spice: "Spices"
};

function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [utterance, setUtterance] = useState("");
  const [muted, setMuted] = useState(false);
  const [listening, setListening] = useState(false);
  const [caption, setCaption] = useState("Ready.");
  const [agentSteps, setAgentSteps] = useState<AgentStep[]>([]);
  const [runResult, setRunResult] = useState<AgentRunResult | null>(null);
  const [activeScenario, setActiveScenario] = useState<DemoScenario | null>(null);
  const [cart, setCart] = useState<CartState | null>(null);
  const [patchText, setPatchText] = useState("");
  const [isPatching, setIsPatching] = useState(false);

  useEffect(() => {
    const greeting = `Hey ${profile.name}, I’m Kirana AI. Tell me what you want to cook, buy, or prepare for.`;
    const timer = window.setTimeout(() => {
      setCaption(greeting);
      speak(greeting, muted);
    }, 550);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!listening) {
      speak(caption, muted);
    }
  }, [caption, muted, listening]);

  const runAgentFlow = async (input: string) => {
    const trimmed = input.trim();
    if (!trimmed) return;

    setScreen("working");
    setUtterance(trimmed);
    setRunResult(null);
    setActiveScenario(null);
    setCart(null);
    setCaption("Swarm started. I’m assigning specialist agents.");

    if (isRealAgentEnabled()) {
      setAgentSteps(initialRealAgentSteps());
      try {
        const result = await runRemoteAgentStream(trimmed, (stepId, status, message) => {
          setAgentSteps((current) =>
            updateStepStatus(current.length ? current : initialRealAgentSteps(), stepId, status, message)
          );
          setCaption(message);
        });
        setRunResult(result);
        setActiveScenario(result.scenario);
        setCart(result.scenario.cart);
        setCaption(result.voiceScript);
        window.setTimeout(() => setScreen("cart"), 850);
        return;
      } catch {
        setCaption("Real API mode was unavailable, so I’m using the local demo fallback.");
      }
    }

    const demoResult = await runKiranaSwarm(trimmed, (steps, activeMessage) => {
      setAgentSteps(steps);
      setCaption(activeMessage);
    });

    setRunResult(demoResult);
    setActiveScenario(demoResult.scenario);
    setCart(demoResult.scenario.cart);
    setCaption(demoResult.voiceScript);
    window.setTimeout(() => setScreen("cart"), 1250);
  };

  const startVoiceCommand = async () => {
    if (listening) return;

    stopSpeaking();
    setListening(true);
    setCaption("Listening. Speak your request in English, Hindi, or another language.");

    try {
      let transcript = "";
      let languageLabel = "auto";

      if (supportsVoiceRecording()) {
        const recording = await recordVoiceCommand({
          maxMs: 10000,
          onStatus: setCaption
        });
        setCaption("Transcribing with ElevenLabs Scribe.");
        const result = await transcribeVoiceCommand(recording);
        transcript = result.text;
        languageLabel = result.languageCode ?? "auto";
      } else {
        setCaption("Recording is unavailable. Trying browser speech recognition.");
        transcript = await browserSpeechToText();
      }

      const cleaned = transcript.trim();
      if (!cleaned) {
        throw new Error("No speech was detected. Please try again.");
      }

      setUtterance(cleaned);
      setCaption(`Captured (${languageLabel}): ${cleaned}`);
      setListening(false);
      await runAgentFlow(cleaned);
    } catch (error) {
      setListening(false);
      setCaption(error instanceof Error ? error.message : "Voice command failed. Please try again.");
    }
  };

  const handlePatch = async () => {
    if (!cart || isPatching) return;
    const text = patchText.trim().toLowerCase();
    if (!text) return;

    if (!text.includes("friend") && !text.includes("people") && !text.includes("serving")) {
      const nextCommand = patchText.trim();
      setPatchText("");
      setIsPatching(false);
      await runAgentFlow(nextCommand);
      return;
    }

    setIsPatching(true);
    const nextCart = await applyDinnerForFriendsPatch(cart, setCaption);
    setCart(nextCart);
    setPatchText("");
    setIsPatching(false);
  };

  const updateQuantity = (itemId: string, delta: number) => {
    if (!cart) return;
    const cartItems = cart.cartItems.map((item) =>
      item.id === itemId
        ? { ...item, quantity: Math.max(1, item.quantity + delta), userModified: true }
        : item
    );
    setCart({
      ...cart,
      cartItems,
      totalEstimateCents: cartItems.reduce(
        (total, item) => total + item.quantity * item.product.priceCents,
        0
      )
    });
    setCaption("Quantity updated. The review cart has not been sent to Kroger.");
  };

  return (
    <main className="app-shell">
      <div className="phone-frame" aria-live="polite">
        <StatusBar />
        {screen === "home" && (
          <HomeScreen
            utterance={utterance}
            setUtterance={setUtterance}
            muted={muted}
            setMuted={setMuted}
            listening={listening}
            caption={caption}
            startMicDemo={startVoiceCommand}
            runAgentFlow={runAgentFlow}
          />
        )}
        {screen === "working" && (
          <WorkingScreen
            utterance={utterance}
            caption={caption}
            agentSteps={agentSteps}
            result={runResult}
            activeScenario={activeScenario}
            muted={muted}
            setMuted={setMuted}
            onBack={() => setScreen("home")}
          />
        )}
        {screen === "cart" && cart && activeScenario && (
          <CartScreen
            cart={cart}
            scenario={activeScenario}
            caption={caption}
            muted={muted}
            setMuted={setMuted}
            patchText={patchText}
            setPatchText={setPatchText}
            isPatching={isPatching}
            handlePatch={handlePatch}
            updateQuantity={updateQuantity}
            approve={() => {
              const approved = approveDemoCart(cart);
              setCart(approved);
              setCaption("Demo cart approved. It is ready for Kroger checkout review.");
            }}
            onBack={() => setScreen("working")}
            onNew={() => {
              setScreen("home");
              setUtterance("");
              setCaption("Ready for the next command.");
            }}
          />
        )}
      </div>
    </main>
  );
}

function StatusBar() {
  return (
    <div className="status-bar" aria-hidden="true">
      <span>9:41</span>
      <span className="status-icons">5G ▰</span>
    </div>
  );
}

function HomeScreen({
  utterance,
  setUtterance,
  muted,
  setMuted,
  listening,
  caption,
  startMicDemo,
  runAgentFlow
}: {
  utterance: string;
  setUtterance: (value: string) => void;
  muted: boolean;
  setMuted: (value: boolean) => void;
  listening: boolean;
  caption: string;
  startMicDemo: () => void;
  runAgentFlow: (value: string) => void;
}) {
  return (
    <section className="screen home-screen">
      <header className="top-nav">
        <div>
          <p className="eyebrow">Kroger-ready demo</p>
          <h1>Kirana AI</h1>
        </div>
        <IconButton
          label={muted ? "Unmute voice" : "Mute voice"}
          onClick={() => setMuted(!muted)}
          icon={muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        />
      </header>

      <div className="profile-hero">
        <img src={profile.avatar} alt={`${profile.name} profile`} />
        <div className="profile-ring" />
      </div>

      <div className="home-copy">
        <p className="eyebrow">Voice-first shopping agent</p>
        <h2>Hey {profile.name}, what can I help you get today?</h2>
        <p>Say a meal, trip, product need, or cart change. Kirana AI builds the review cart.</p>
      </div>

      <form
        className="ask-form"
        onSubmit={(event) => {
          event.preventDefault();
          runAgentFlow(utterance);
        }}
      >
        <label htmlFor="ask-input">Command</label>
        <div className="input-row">
          <input
            id="ask-input"
            value={utterance}
            onChange={(event) => setUtterance(event.target.value)}
            placeholder="Ask for butter chicken, sunscreen, snacks..."
          />
          <button className="send-button" type="submit" aria-label="Send command">
            <Send size={18} />
          </button>
        </div>
      </form>

      <div className="example-strip" aria-label="Demo examples">
        {[
          ...demoScenarios.flatMap((scenario) => scenario.inputExamples.slice(0, 2)),
          "I have a cold, can you get some medicines for me?",
          "Get electrolyte drinks and tissues"
        ].map((example) => (
          <button key={example} onClick={() => runAgentFlow(example)} type="button">
            {example}
          </button>
        ))}
      </div>

      <button
        className={`mic-button ${listening ? "is-listening" : ""}`}
        onClick={startMicDemo}
        type="button"
        aria-label="Start microphone"
      >
        <Mic size={30} />
        <span>{listening ? "Listening" : "Mic"}</span>
      </button>

      <CaptionBar caption={caption} />
    </section>
  );
}

function WorkingScreen({
  utterance,
  caption,
  agentSteps,
  result,
  activeScenario,
  muted,
  setMuted,
  onBack
}: {
  utterance: string;
  caption: string;
  agentSteps: AgentStep[];
  result: AgentRunResult | null;
  activeScenario: DemoScenario | null;
  muted: boolean;
  setMuted: (value: boolean) => void;
  onBack: () => void;
}) {
  const progress = agentSteps.length
    ? Math.round((agentSteps.filter((step) => step.status === "done").length / agentSteps.length) * 100)
    : 0;
  const scenario = activeScenario ?? result?.scenario;

  return (
    <section className="screen working-screen">
      <header className="top-nav compact">
        <IconButton label="Back" onClick={onBack} icon={<ChevronLeft size={20} />} />
        <div>
          <p className="eyebrow">Agent swarm active</p>
          <h1>Kirana AI</h1>
        </div>
        <IconButton
          label={muted ? "Unmute voice" : "Mute voice"}
          onClick={() => setMuted(!muted)}
          icon={muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        />
      </header>

      <div className="mission-card">
        <div className="mission-icon">
          <Wand2 size={20} />
        </div>
        <div>
          <p className="eyebrow">Interpreted command</p>
          <h2>{scenario?.parsedIntent.userGoal ?? utterance}</h2>
          <p>{utterance}</p>
        </div>
      </div>

      <div className="progress-track">
        <div className="progress-copy">
          <span>{progress}%</span>
          <p>{caption}</p>
        </div>
        <div className="progress-bar">
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>

      <div className="agent-grid">
        {agentSteps.map((step) => (
          <AgentCard key={step.id} step={step} />
        ))}
      </div>

      {scenario && (
        <>
          <SectionHeader title="Firecrawl Sources" icon={<Radio size={16} />} />
          <div className="source-list">
            {scenario.firecrawlSources.map((source) => (
              <article className="source-card" key={source.id}>
                <div>
                  <p className="host">{source.host}</p>
                  <h3>{source.title}</h3>
                  <p>{source.insight}</p>
                </div>
                <span>{Math.round(source.confidence * 100)}%</span>
              </article>
            ))}
          </div>

          <SectionHeader title="Requirement Swarm" icon={<PackageCheck size={16} />} />
          <div className="requirement-grid">
            {scenario.requiredItems.map((item) => (
              <article className="requirement-card" key={item.id}>
                <div>
                  <p>{categoryLabel[item.category]}</p>
                  <h3>{item.displayName}</h3>
                </div>
                <span>
                  {item.quantity} {item.unit}
                </span>
              </article>
            ))}
          </div>
        </>
      )}

      <CaptionBar caption={caption} />
    </section>
  );
}

function CartScreen({
  cart,
  scenario,
  caption,
  muted,
  setMuted,
  patchText,
  setPatchText,
  isPatching,
  handlePatch,
  updateQuantity,
  approve,
  onBack,
  onNew
}: {
  cart: CartState;
  scenario: DemoScenario;
  caption: string;
  muted: boolean;
  setMuted: (value: boolean) => void;
  patchText: string;
  setPatchText: (value: string) => void;
  isPatching: boolean;
  handlePatch: () => void;
  updateQuantity: (itemId: string, delta: number) => void;
  approve: () => void;
  onBack: () => void;
  onNew: () => void;
}) {
  const groupedItems = useMemo(() => {
    return cart.cartItems.reduce<Record<string, CartItem[]>>((groups, item) => {
      groups[item.category] = groups[item.category] ?? [];
      groups[item.category].push(item);
      return groups;
    }, {});
  }, [cart.cartItems]);

  return (
    <section className="screen cart-screen">
      <header className="top-nav compact">
        <IconButton label="Back" onClick={onBack} icon={<ChevronLeft size={20} />} />
        <div>
          <p className="eyebrow">Checkout review</p>
          <h1>Kirana AI</h1>
        </div>
        <IconButton
          label={muted ? "Unmute voice" : "Mute voice"}
          onClick={() => setMuted(!muted)}
          icon={muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        />
      </header>

      <div className="cart-hero">
        <div>
          <p className="eyebrow">{cart.checkoutStatus === "demo_ready" ? "Approved demo" : "Ready cart"}</p>
          <h2>{cart.title}</h2>
          <p>{cart.store}</p>
        </div>
        <div className="total-badge">
          <span>{currency(cart.totalEstimateCents)}</span>
          <p>{cart.cartItems.length} items</p>
        </div>
      </div>

      <div className="cart-meta">
        <span>
          <Store size={14} />
          Kroger-ready
        </span>
        <span>
          <ShieldCheck size={14} />
          Review required
        </span>
        <span>
          <Clock3 size={14} />
          Demo mode
        </span>
      </div>

      <div className="firecrawl-summary">
        <Sparkles size={18} />
        <div>
          <p>Firecrawl grounded this cart</p>
          <span>{scenario.firecrawlSources.length} sources converted into requirements and product constraints.</span>
        </div>
      </div>

      {Object.entries(groupedItems).map(([category, items]) => (
        <section className="cart-group" key={category}>
          <SectionHeader title={categoryLabel[category as CartItem["category"]]} icon={<ShoppingCart size={16} />} />
          {items.map((item) => (
            <article className="cart-item" key={item.id}>
              <img src={item.product.imageUrl} alt={item.product.name} loading="lazy" />
              <div className="cart-item-main">
                <div>
                  <h3>{item.product.name}</h3>
                  <p>
                    {item.product.brand} · {item.product.size}
                  </p>
                </div>
                <span className={`match-pill ${item.product.substitutionLevel}`}>
                  {item.product.substitutionLevel}
                </span>
                <p className="match-reason">{item.product.matchReason}</p>
              </div>
              <div className="quantity-control">
                <IconButton
                  label="Decrease quantity"
                  onClick={() => updateQuantity(item.id, -1)}
                  icon={<Minus size={14} />}
                />
                <strong>{item.quantity}</strong>
                <IconButton
                  label="Increase quantity"
                  onClick={() => updateQuantity(item.id, 1)}
                  icon={<Plus size={14} />}
                />
                <span>{currency(item.product.priceCents * item.quantity)}</span>
              </div>
            </article>
          ))}
        </section>
      ))}

      {cart.warnings.length > 0 && (
        <div className="warning-list">
          {cart.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}

      {cart.missingItems && cart.missingItems.length > 0 && (
        <div className="missing-list">
          <SectionHeader title="Not Available" icon={<ShieldCheck size={16} />} />
          {cart.missingItems.map((item) => (
            <article className="missing-item" key={item.id}>
              <h3>{item.displayName}</h3>
              <p>{item.reason}</p>
            </article>
          ))}
        </div>
      )}

      <form
        className="patch-form"
        onSubmit={(event) => {
          event.preventDefault();
          handlePatch();
        }}
      >
        <label htmlFor="patch-input">Change something</label>
        <div className="input-row">
          <input
            id="patch-input"
            value={patchText}
            onChange={(event) => setPatchText(event.target.value)}
            placeholder="Actually two friends are coming..."
          />
          <button className="send-button" type="submit" disabled={isPatching} aria-label="Apply cart change">
            {isPatching ? <Loader2 className="spin" size={18} /> : <RefreshCcw size={18} />}
          </button>
        </div>
      </form>

      <div className="sticky-actions">
        <CaptionBar caption={caption} compact />
        <div className="action-row">
          <button className="secondary-action" type="button" onClick={onNew}>
            New request
          </button>
          <button className="primary-action" type="button" onClick={approve}>
            {cart.checkoutStatus === "demo_ready" ? (
              <>
                <BadgeCheck size={18} />
                Demo approved
              </>
            ) : (
              <>
                <CircleDollarSign size={18} />
                Buy: Ready for checkout review
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}

function AgentCard({ step }: { step: AgentStep }) {
  return (
    <article className={`agent-card ${step.status}`}>
      <div className="agent-card-head">
        <div className="agent-icon">
          {step.status === "done" ? (
            <Check size={16} />
          ) : step.status === "running" ? (
            <Loader2 className="spin" size={16} />
          ) : (
            <Activity size={16} />
          )}
        </div>
        <span>{step.agentName}</span>
      </div>
      <h3>{step.title}</h3>
      <p>{step.description}</p>
      <div className="tool-chip">{step.toolName}</div>
    </article>
  );
}

function SectionHeader({ title, icon }: { title: string; icon: React.ReactNode }) {
  return (
    <div className="section-header">
      {icon}
      <h2>{title}</h2>
    </div>
  );
}

function CaptionBar({ caption, compact = false }: { caption: string; compact?: boolean }) {
  return (
    <div className={`caption-bar ${compact ? "compact" : ""}`}>
      <span />
      <p>{caption}</p>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  icon
}: {
  label: string;
  onClick: () => void;
  icon: React.ReactNode;
}) {
  return (
    <button className="icon-button" onClick={onClick} type="button" aria-label={label} title={label}>
      {icon}
    </button>
  );
}

export default App;
