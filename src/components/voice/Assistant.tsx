import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { X } from "lucide-react";
import { ListeningRing } from "@/components/brand/ListeningRing";
import { useUIStore } from "@/store/useUIStore";
import { useVoiceStore, type VoiceStatus } from "@/store/useVoiceStore";
import { runUndo } from "@/lib/voice/actions";
import { isChatPath } from "@/lib/chat/path";
import { cn } from "@/lib/cn";
import { useSpeaking } from "@/lib/voice/useSpeaking";

/** Qué dice el asistente en cada estado (docs/09 §4.4). Corto, en tú, sin admiraciones. */
export const VOICE_COPY: Record<
  VoiceStatus,
  { title: string; hint: string; action: string }
> = {
  apagado: {
    title: "Toca el aro y te escucho",
    hint: "Luego basta con decir «Aura»",
    action: "Empezar a escucharte",
  },
  esperando: {
    title: "Di «Aura» y lo que necesitas",
    hint: "Te escucho mientras la app está abierta",
    action: "Hablar ya, sin decir «Aura»",
  },
  atento: {
    title: "Dime",
    hint: "Una tarea, una pregunta o a dónde ir",
    action: "Dejar de tomar el pedido",
  },
  pausa: {
    title: "En pausa",
    hint: "Vuelvo a escuchar en cuanto regreses",
    action: "Hablar ya",
  },
  bloqueado: {
    title: "No tengo permiso del micrófono",
    hint: "Permítelo en el navegador y toca el aro",
    action: "Intentar otra vez con el micrófono",
  },
  "sin-soporte": {
    title: "Este navegador no escucha",
    hint: "Escribe lo que tienes",
    action: "Abrir la captura",
  },
};

/** Tocar el aro: en un navegador sin voz abre la captura escrita; si no, despierta al asistente. */
export function useAssistantPress(): () => void {
  const wake = useVoiceStore((state) => state.wake);
  const openCapture = useUIStore((state) => state.openCapture);
  const status = useVoiceStore((state) => state.status);
  return () => (status === "sin-soporte" ? openCapture() : wake());
}

/** ¿El aro sigue la voz? Solo cuando de verdad está oyendo. */
export function isLive(status: VoiceStatus): boolean {
  return status === "esperando" || status === "atento";
}

/** El asistente en la barra lateral: el aro vivo y una línea de estado. Reemplaza "Capturar". */
export function AssistantPill() {
  const status = useVoiceStore((state) => state.status);
  const press = useAssistantPress();
  const copy = VOICE_COPY[status];
  return (
    <button
      type="button"
      onClick={press}
      data-tour="aura-pill"
      aria-label={copy.action}
      className="flex w-full items-center gap-3 rounded-card border border-line bg-elevated px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:border-lineStrong"
    >
      <ListeningRing
        size={32}
        live={isLive(status)}
        awake={status === "atento"}
      />
      <span className="flex min-w-0 flex-col">
        <span className="text-aux font-medium text-text">
          {status === "atento" ? "Te escucho" : copy.title}
        </span>
        <span className="text-micro text-muted">
          {status === "esperando" ? "O tócame para hablar" : copy.hint}
        </span>
      </span>
    </button>
  );
}

/**
 * Lo que oye, lo que piensa y lo que contesta, como un mensaje de Aura arriba de cualquier
 * pantalla (docs/09 §4.4): su nombre, el texto en grande y una barra del color de la app que
 * recorre el borde. Mientras le pregunta a Haiku, el aro del logo se llena y se vacía. En el chat
 * no sale: ahí la conversación ya lo muestra.
 */
export function AssistantOverlay() {
  const status = useVoiceStore((state) => state.status);
  const transcript = useVoiceStore((state) => state.transcript);
  const feedback = useVoiceStore((state) => state.feedback);
  const feedbackUndo = useVoiceStore((state) => state.feedbackUndo);
  const thinking = useVoiceStore((state) => state.thinking);
  const setFeedback = useVoiceStore((state) => state.setFeedback);
  const choices = useVoiceStore((state) => state.choices);
  const choose = useVoiceStore((state) => state.choose);
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  // En el chat todo se ve en la conversación (docs/20): el mensaje flotante sobra.
  const onChat = isChatPath(location.pathname);
  // Mientras pregunta algo, se ve la pregunta con sus opciones, no lo que va oyendo.
  const listening = status === "atento" && !choices && !thinking;
  const message = listening ? transcript || "Dime…" : feedback;
  // Con la hoja de captura abierta, la hoja ya muestra (y dice) cómo quedan las tareas: el
  // mensaje no se pone encima. Si Aura pregunta o escucha, sí se ve.
  const captureOpen = useUIStore((state) => state.captureOpen);
  const visible = !onChat && Boolean(message) && (!captureOpen || listening || Boolean(choices));
  // Largo y ya no habla: se ve corto (tres líneas) y se abre al tocarlo.
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [feedback]);
  const canUndo = !listening && feedbackUndo && !choices;
  // Mientras habla, el aro sigue su voz; mientras escucha, la tuya; pensando, se llena en bucle.
  const speaking = useSpeaking();
  const active = listening || thinking || speaking;
  const label = thinking
    ? "Aura · pensando"
    : listening
      ? "Aura · te escucho"
      : speaking
        ? "Aura · hablando"
        : "Aura";
  const loop = { duration: 3.2, ease: "linear" as const, repeat: Infinity };

  const undo = () => {
    setFeedback(runUndo() ?? "No hay nada que deshacer");
    window.setTimeout(() => setFeedback(null), 2600);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-3 nav:left-60 nav:top-4"
    >
      <AnimatePresence>
        {visible && (
          <motion.div
            key="aura-mensaje"
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -14, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -10, scale: 0.99 }
            }
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            // Se quita deslizándolo hacia arriba, para ver lo que tapa.
            drag={listening ? false : "y"}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.6, bottom: 0.05 }}
            onDragEnd={(_, info) => {
              if (info.offset.y < -24 || info.velocity.y < -300) setFeedback(null);
            }}
            className="pointer-events-auto relative w-full max-w-lg touch-pan-x"
          >
            {/* El brillo: mientras escucha, piensa o habla, late del color de la app (está viva). */}
            <motion.span
              aria-hidden="true"
              className="absolute -inset-1.5 rounded-[26px] blur-lg"
              style={{
                background:
                  "linear-gradient(120deg, rgb(var(--accent)), rgb(var(--accent-2)))",
              }}
              initial={false}
              animate={
                active && !reduceMotion
                  ? { opacity: [0.18, 0.55, 0.18] }
                  : { opacity: active ? 0.35 : 0.12 }
              }
              transition={
                active && !reduceMotion
                  ? { duration: 1.8, ease: "easeInOut", repeat: Infinity }
                  : { duration: 0.4 }
              }
            />
            <div className="relative overflow-hidden rounded-[20px] p-[2px] shadow-modal">
              {/* El borde: una barra del color de la app que le da la vuelta al mensaje. */}
              <span
                aria-hidden="true"
                className="absolute left-1/2 top-1/2 aspect-square w-[160%] -translate-x-1/2 -translate-y-1/2"
              >
                <motion.span
                  className="absolute inset-0"
                  style={{
                    background:
                      "conic-gradient(from 0deg, rgb(var(--accent)) 0deg, rgb(var(--accent-2)) 60deg, rgb(var(--accent) / 0.12) 130deg, rgb(var(--accent) / 0.12) 230deg, rgb(var(--accent-2) / 0.6) 300deg, rgb(var(--accent)) 360deg)",
                  }}
                  animate={reduceMotion ? undefined : { rotate: 360 }}
                  transition={loop}
                />
              </span>
              <div className="relative flex flex-col gap-2 rounded-[18px] bg-elevated px-3 py-2.5 nav:gap-3 nav:px-4 nav:py-3">
                <div className="flex items-start gap-3">
                  <ListeningRing
                    size={30}
                    live={listening || speaking}
                    source={speaking && !listening ? "voz" : "mic"}
                    awake={listening}
                    thinking={thinking}
                    className="mt-0.5"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-micro font-medium text-accent">
                      {label}
                    </span>
                    {/* Mientras habla se lee completo; después, tres líneas (se abre al tocarlo). */}
                    <p
                      onClick={() => setExpanded((value) => !value)}
                      className={cn(
                        "text-body",
                        listening && !transcript ? "text-muted" : "text-text",
                        // En el teléfono cabe menos por línea: se ven más líneas antes de cortarse.
                        !listening && !speaking && !expanded && "line-clamp-6 nav:line-clamp-4",
                      )}
                    >
                      {message}
                    </p>
                  </div>
                  {!listening && (
                    <button
                      type="button"
                      onClick={() => setFeedback(null)}
                      aria-label="Cerrar el mensaje de Aura"
                      className="-mr-1 -mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-surface hover:text-text"
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
                {canUndo && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={undo}
                      className="min-h-[36px] rounded-full px-3 text-aux font-medium text-accent transition-colors duration-150 ease-out hover:bg-surface"
                    >
                      Deshacer
                    </button>
                  </div>
                )}
                {choices && (
                  <span className="grid grid-cols-2 gap-2 nav:flex nav:flex-wrap nav:pl-[42px]">
                    {choices.map((choiceLabel, index) => (
                      <button
                        key={choiceLabel}
                        type="button"
                        onClick={() => choose(index)}
                        className="min-h-[44px] rounded-button border border-lineStrong px-3 text-aux text-text transition-colors duration-150 ease-out hover:border-accent hover:text-accent active:border-accent nav:min-h-[36px] nav:rounded-full"
                      >
                        {choiceLabel}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
