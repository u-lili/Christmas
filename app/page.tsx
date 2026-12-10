"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, KeyboardEvent, PointerEvent, ReactNode } from "react";
import useChristmasAudio from "./christmas-audio";
import Knit from "./knit";
import {
  countCharacters, isTreePoint, MAX_MESSAGE_LENGTH, MAX_NAME_LENGTH, MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH, ornamentColors, ornamentTypes, overlapsOrnament, threadColors,
} from "./tree-data";
import type { Placement, PublicMessage } from "./tree-data";

type Ornament = Pick<PublicMessage, "type" | "color">;
type Draft = Pick<PublicMessage, "name" | "message" | "threadColor"> & {
  type: Ornament["type"] | "";
  color: Ornament["color"] | "";
  password: string;
};
type Phase = "edit" | "place" | "confirm";

function newDraft(): Draft {
  return {
    name: "", message: "", password: "",
    type: "", color: "", threadColor: "",
  };
}

const initialTreePoint: Placement = { x: .5, y: .52 };

const particles = [
  [84, 18, 9], [90, 1, 12], [92, 37, 10], [98, 28, 14], [87, 44, 15], [93, 9, 11],
  [96, 54, 13], [89, 62, 16], [97, 5, 10], [94, 48, 12], [91, 26, 15], [99, 57, 13],
];

function Crystal({ type, color }: Ornament) {
  const tint = ornamentColors.find((option) => option.id === color)?.hex ?? "transparent";
  return (
    <span className="crystal" data-color={color} style={{ "--crystal-tint": tint } as CSSProperties}>
      <span className="crystal-shape" style={{ "--crystal-image": `url("/crystals/${type}.webp")` } as CSSProperties} />
    </span>
  );
}

function Modal({ label, children, onDismiss, showScene = false }: {
  label: string;
  children: ReactNode;
  onDismiss: () => void;
  showScene?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pointerClickStartedHere = useRef(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className={showScene ? "glass modal message-modal" : "glass modal"}
      aria-label={label}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onPointerDown={(event) => { pointerClickStartedHere.current = event.button === 0; }}
      onPointerCancel={() => { pointerClickStartedHere.current = false; }}
      onClickCapture={(event) => {
        // A placement tap can open the dialog on pointerup, before its click arrives.
        if (event.detail > 0 && !pointerClickStartedHere.current) {
          event.preventDefault();
          event.stopPropagation();
        }
        pointerClickStartedHere.current = false;
      }}
      onClick={(event) => { if (event.target === event.currentTarget) onDismiss(); }}
    >
      <div className="modal-content">
        <button type="button" className="close" aria-label="닫기" onClick={onDismiss}>×</button>
        {children}
      </div>
    </dialog>
  );
}

export default function Home() {
  const [messages, setMessages] = useState<PublicMessage[]>([]);
  const [loadError, setLoadError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [phase, setPhase] = useState<Phase>();
  const [draft, setDraft] = useState<Draft>(newDraft);
  const [position, setPosition] = useState<Placement>();
  const [pointerPoint, setPointerPoint] = useState<Placement>();
  const [openMessage, setOpenMessage] = useState<PublicMessage>();
  const [movingMessage, setMovingMessage] = useState<PublicMessage>();
  const [movePassword, setMovePassword] = useState("");
  const [deleteStage, setDeleteStage] = useState<"password" | "confirm">();
  const [deletePassword, setDeletePassword] = useState("");
  const [shareLink, setShareLink] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [newId, setNewId] = useState("");
  const bounds = useRef<HTMLDivElement>(null);
  const activePointer = useRef<number | null>(null);
  const audio = useChristmasAudio();
  const decoration = movingMessage ?? draft;
  const selectedOrnament = decoration.type && decoration.color ? { type: decoration.type, color: decoration.color } : undefined;
  const placedOrnaments = movingMessage ? messages.filter((message) => message.id !== movingMessage.id) : messages;
  const keyboardPoint = position ?? (movingMessage ? { x: movingMessage.x, y: movingMessage.y } : initialTreePoint);
  const pendingPoint = phase === "place" ? pointerPoint ?? keyboardPoint : position;
  const canPlacePending = pendingPoint && isTreePoint(pendingPoint) && !overlapsOrnament(pendingPoint, placedOrnaments);

  const loadMessages = useCallback(async (signal?: AbortSignal) => {
    setLoadError("");
    try {
      const response = await fetch("/api/messages", { signal, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setMessages(data.messages);
      setLoaded(true);
    } catch (failure) {
      if (signal?.aborted) return;
      setLoadError(failure instanceof Error ? failure.message : "트리를 불러오지 못했어요.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadMessages(controller.signal);
    return () => controller.abort();
  }, [loadMessages]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (phase === "place") bounds.current?.focus({ preventScroll: true });
  }, [phase]);

  function startDraft() {
    audio.start();
    setDraft(newDraft());
    setPosition(undefined);
    setPointerPoint(undefined);
    setError("");
    setPhase("edit");
  }

  function updateDraft<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  function startPlacement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const length = countCharacters(draft.message.trim());
    if (length === 0 || length > MAX_MESSAGE_LENGTH || !draft.name.trim()) {
      setError("이름과 25자 이내의 메시지를 입력해 주세요.");
      return;
    }
    if (!draft.password.trim() || countCharacters(draft.password) < MIN_PASSWORD_LENGTH) {
      setError(`메시지 비밀번호를 ${MIN_PASSWORD_LENGTH}자 이상 입력해 주세요.`);
      return;
    }
    if (!selectedOrnament || !draft.threadColor) {
      setError("오너먼트와 크리스털 색, 뜨개실 색을 모두 선택해 주세요.");
      return;
    }
    setError("");
    setPointerPoint(undefined);
    setNotice("");
    setPhase("place");
  }

  function startMove(message: PublicMessage) {
    audio.start();
    setOpenMessage(undefined);
    setMovingMessage(message);
    setMovePassword("");
    setPosition(undefined);
    setPointerPoint(undefined);
    setNotice("");
    setError("");
    setPhase("place");
  }

  function returnFromPlacement() {
    setPointerPoint(undefined);
    setNotice("");
    setError("");
    if (movingMessage) {
      setOpenMessage(messages.find((message) => message.id === movingMessage.id));
      setMovingMessage(undefined);
      setMovePassword("");
      setPosition(undefined);
      setPhase(undefined);
      return;
    }
    setPhase("edit");
  }

  function chooseAnotherPoint() {
    if (busy) return;
    setMovePassword("");
    setError("");
    setPhase("place");
  }

  function choosePoint(point: Placement) {
    if (!isTreePoint(point)) {
      setNotice("트리 가지 안에 오너먼트를 놓아 주세요.");
      return;
    }
    if (overlapsOrnament(point, placedOrnaments)) {
      setNotice("이미 오너먼트가 걸려 있어요. 옆 가지를 골라 주세요.");
      return;
    }
    setPosition(point);
    setPointerPoint(undefined);
    setNotice("");
    setError("");
    setPhase("confirm");
  }

  function pointerPosition(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
  }

  function stopTrackingPointer(event: PointerEvent<HTMLDivElement>) {
    if (activePointer.current !== event.pointerId) return;
    activePointer.current = null;
    setPointerPoint(undefined);
  }

  function placeWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      returnFromPlacement();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!event.repeat) choosePoint(keyboardPoint);
      return;
    }
    const adjustments: Record<string, Placement> = {
      ArrowLeft: { x: -.025, y: 0 }, ArrowRight: { x: .025, y: 0 },
      ArrowUp: { x: 0, y: -.025 }, ArrowDown: { x: 0, y: .025 },
    };
    const adjustment = adjustments[event.key];
    if (!adjustment) return;
    event.preventDefault();
    setPointerPoint(undefined);
    const point = { x: keyboardPoint.x + adjustment.x, y: keyboardPoint.y + adjustment.y };
    if (isTreePoint(point)) setPosition(point);
  }

  async function saveMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !position || !selectedOrnament || !decoration.threadColor) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(movingMessage ? `/api/messages/${encodeURIComponent(movingMessage.id)}` : "/api/messages", {
        method: movingMessage ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(movingMessage ? { ...position, password: movePassword } : { ...draft, ...position }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) {
          setPhase("place");
          setPosition(undefined);
          setMovePassword("");
          setNotice(data.error);
          await loadMessages();
          return;
        }
        if (movingMessage && response.status === 404) {
          setMessages((previous) => previous.filter((message) => message.id !== movingMessage.id));
          setMovingMessage(undefined);
          setMovePassword("");
          setPhase(undefined);
          setNotice(data.error);
          return;
        }
        if (movingMessage && response.status === 403) setMovePassword("");
        throw new Error(data.error);
      }
      setMessages((previous) => movingMessage
        ? previous.map((message) => message.id === movingMessage.id ? data.message : message)
        : [...previous, data.message]);
      setNewId(data.message.id);
      setDraft(newDraft());
      setMovingMessage(undefined);
      setMovePassword("");
      setPosition(undefined);
      setPhase(undefined);
      audio.playHang();
      setNotice(movingMessage ? "장식 위치를 바꿨어요." : "트리에 마음을 걸었어요.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "메시지를 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  function closeMessage() {
    if (busy) return;
    setOpenMessage(undefined);
    setDeleteStage(undefined);
    setDeletePassword("");
    setError("");
  }

  async function removeMessage() {
    if (!openMessage || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/messages/${encodeURIComponent(openMessage.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await response.json();
      if (!response.ok) {
        setDeleteStage("password");
        setDeletePassword("");
        throw new Error(data.error);
      }
      setMessages((previous) => previous.filter((message) => message.id !== openMessage.id));
      setOpenMessage(undefined);
      setDeleteStage(undefined);
      setDeletePassword("");
      setNotice("트리에서 메시지를 지웠어요.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "메시지를 지우지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  async function shareTree() {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("트리 링크를 복사했어요.");
    } catch {
      setShareLink(url);
    }
  }

  return (
    <main className="christmas">
      <div className="scene">
        <div className="scene-picture" />
        <div className="snow" aria-hidden="true">
          {particles.map(([x, y, duration], index) => (
            <i key={index} style={{ left: `${x}%`, top: `${y}%`, animationDuration: `${duration}s`, animationDelay: `-${index}s` }} />
          ))}
        </div>
        <div
          className={`tree ${phase === "place" ? "tree-placing" : ""}`}
          ref={bounds}
          tabIndex={phase === "place" ? 0 : undefined}
          role={phase === "place" ? "button" : undefined}
          aria-label={phase === "place" ? "오너먼트 위치 선택. 방향키로 이동하고 Enter로 놓기" : undefined}
          data-cursor={phase === "place" && pointerPoint ? canPlacePending ? "ornament" : "unavailable" : undefined}
          onKeyDown={phase === "place" ? placeWithKeyboard : undefined}
          onClick={phase === "place" ? (event) => {
            if (event.detail === 0) choosePoint(keyboardPoint);
          } : undefined}
          onPointerDown={phase === "place" ? (event) => {
            if (!event.isPrimary || event.button !== 0) return;
            activePointer.current = event.pointerId;
            event.currentTarget.setPointerCapture(event.pointerId);
            setPointerPoint(pointerPosition(event));
          } : undefined}
          onPointerMove={phase === "place" ? (event) => {
            if (event.pointerType === "mouse" || activePointer.current === event.pointerId) {
              setPointerPoint(pointerPosition(event));
            }
          } : undefined}
          onPointerUp={phase === "place" ? (event) => {
            if (activePointer.current !== event.pointerId) return;
            activePointer.current = null;
            if (event.pointerType !== "mouse") setPointerPoint(undefined);
            choosePoint(pointerPosition(event));
          } : undefined}
          onPointerLeave={phase === "place" ? (event) => {
            if (activePointer.current !== event.pointerId) setPointerPoint(undefined);
          } : undefined}
          onPointerCancel={stopTrackingPointer}
          onLostPointerCapture={stopTrackingPointer}
          data-testid="tree"
        >
          {placedOrnaments.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ornament ${item.id === newId ? "ornament-new" : ""}`}
              style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%` }}
              tabIndex={phase ? -1 : 0}
              disabled={Boolean(phase)}
              aria-label={`${item.name}님의 메시지 열기`}
              onClick={() => { setError(""); setOpenMessage(item); }}
            ><Crystal type={item.type} color={item.color} /></button>
          ))}
          {(phase === "place" || phase === "confirm") && selectedOrnament && pendingPoint && (
            <span
              className={`ornament ${phase === "place" ? "ornament-pointer" : "ornament-draft"}`}
              style={{ left: `${pendingPoint.x * 100}%`, top: `${pendingPoint.y * 100}%` }}
              data-valid={canPlacePending}
              aria-hidden="true"
            >
              <Crystal {...selectedOrnament} />
            </span>
          )}
        </div>
      </div>
      <div className="vignette" aria-hidden="true" />

      <header className="masthead">
        {phase === "place" ? (
          <button
            className="icon-button"
            type="button"
            aria-label={movingMessage ? "메시지로 돌아가기" : "작성으로 돌아가기"}
            title={movingMessage ? "메시지로 돌아가기" : "작성으로 돌아가기"}
            onClick={returnFromPlacement}
          >←</button>
        ) : (
          <span className="brand"><span className="brand-star" aria-hidden="true">✧</span> A CHRISTMAS TREE</span>
        )}
        <div className="header-actions">
          <button
            className="icon-button sound-toggle"
            type="button"
            aria-label="소리"
            aria-pressed={audio.playing}
            title={audio.playing ? "소리 끄기" : "소리 켜기"}
            onClick={audio.toggle}
          ><span aria-hidden="true">♫</span></button>
          {!phase && <button className="share" type="button" onClick={shareTree}><span aria-hidden="true">↗</span> 트리 공유하기</button>}
        </div>
      </header>

      {!phase && (
        <section className="hero" aria-labelledby="title">
          <div className="hero-flourish" aria-hidden="true"><span />✧</div>
          <h1 id="title">White<br /><em>Christmas</em></h1>
          <button className="primary" type="button" onClick={startDraft} disabled={!loaded}><span aria-hidden="true">✧</span> 트리 장식하기</button>
          <div className="tree-status" aria-live="polite">
            {loadError ? <button type="button" className="text-button" onClick={() => void loadMessages()}>트리 다시 불러오기</button> : (
              <><span className="status-dot" aria-hidden="true" />{loaded ? <><strong>{messages.length}</strong>개의 마음이 걸렸어요</> : "트리를 불러오는 중이에요"}</>
            )}
          </div>
          {loadError && <p className="error" role="alert">{loadError}</p>}
        </section>
      )}

      {phase === "edit" && (
        <section className="editor glass" aria-labelledby="edit-title">
          <button type="button" className="close" aria-label="작성 닫기" onClick={() => setPhase(undefined)}>×</button>
          <h2 id="edit-title">트리 장식하기</h2>
          <form onSubmit={startPlacement}>
            <figure className="knit-preview">
              <figcaption>메시지 미리보기</figcaption>
              {draft.type && <Crystal type={draft.type} color={draft.color || "clear"} />}
              {draft.message.trim() && <Knit text={draft.message} color={draft.threadColor || threadColors[0].id} />}
            </figure>
            <p className="required-note">모든 항목은 필수예요.</p>
            <div className="field-row">
              <label className="field">이름 또는 별명
                <input required value={draft.name} onChange={(event) => {
                  if (countCharacters(event.target.value) <= MAX_NAME_LENGTH) updateDraft("name", event.target.value);
                }} placeholder="이름" autoComplete="nickname" />
              </label>
              <label className="field">메시지 비밀번호
                <input required type="password" minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_LENGTH} value={draft.password} onChange={(event) => updateDraft("password", event.target.value)} placeholder="4자 이상" autoComplete="new-password" />
              </label>
            </div>
            <label className="field">
              <span className="field-label">메시지 <span>{countCharacters(draft.message)} / {MAX_MESSAGE_LENGTH}</span></span>
              <input required value={draft.message} onChange={(event) => {
                if (countCharacters(event.target.value) <= MAX_MESSAGE_LENGTH) updateDraft("message", event.target.value);
              }} placeholder="올겨울에도 따뜻하기를" />
            </label>
            <div className="field-row">
              <label className="field">오너먼트
                <select required value={draft.type} onChange={(event) => updateDraft("type", event.target.value as Draft["type"])}>
                  <option value="" disabled>종류 선택</option>
                  {ornamentTypes.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
              </label>
              <label className="field">크리스털 색
                <select required value={draft.color} onChange={(event) => updateDraft("color", event.target.value as Draft["color"])}>
                  <option value="" disabled>크리스털 색 선택</option>
                  {ornamentColors.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
              </label>
            </div>
            <div className="thread-field">
              <label className="field">뜨개실 색
                <select required value={!draft.threadColor || threadColors.some((option) => option.id === draft.threadColor) ? draft.threadColor : "custom"} onChange={(event) => updateDraft("threadColor", event.target.value === "custom" ? "#c9a0e0" : event.target.value)}>
                  <option value="" disabled>뜨개실 색 선택</option>
                  {threadColors.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  <option value="custom">사용자 지정</option>
                </select>
              </label>
              <input className="thread-picker" type="color" aria-label="사용자 지정 뜨개실 색" value={draft.threadColor.startsWith("#") ? draft.threadColor : "#c9a0e0"} onChange={(event) => updateDraft("threadColor", event.target.value)} />
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" className="primary editor-next">트리에 위치 고르기 <span aria-hidden="true">→</span></button>
          </form>
        </section>
      )}

      {phase === "confirm" && selectedOrnament && (
        <Modal showScene label={movingMessage ? "장식 위치 변경" : "메시지 최종 확인"} onDismiss={chooseAnotherPoint}>
          <div className="modal-crystal"><Crystal {...selectedOrnament} /></div>
          <h2>{movingMessage ? "장식 위치 변경" : "이 장식을 트리에 걸까요?"}</h2>
          {!movingMessage && <div className="modal-knit"><Knit text={draft.message.trim()} color={draft.threadColor} /></div>}
          <p className="byline">– {decoration.name.trim()}</p>
          <form onSubmit={saveMessage}>
            {movingMessage ? (
              <label className="field move-password">메시지 비밀번호
                <input required type="password" autoComplete="off" minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_LENGTH} value={movePassword} readOnly={busy} onChange={(event) => setMovePassword(event.target.value)} placeholder="작성할 때 정한 비밀번호" />
              </label>
            ) : <p className="modal-note">메시지 비밀번호는 위치 변경과 삭제에 사용해요.</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions centered">
              <button type="button" className="secondary" disabled={busy} onClick={chooseAnotherPoint}>위치 다시 고르기</button>
              <button type="submit" className="primary" disabled={busy}>
                {busy ? "저장 중…" : movingMessage ? "위치 저장" : "트리 장식하기"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {openMessage && (
        <Modal showScene label={`${openMessage.name}님의 메시지`} onDismiss={closeMessage}>
          <div className="modal-crystal"><Crystal type={openMessage.type} color={openMessage.color} /></div>
          <div className="modal-knit"><Knit text={openMessage.message} color={openMessage.threadColor} /></div>
          <p className="byline">– {openMessage.name}</p>
          {!deleteStage && (
            <div className="message-actions">
              <button type="button" className="text-button" onClick={() => startMove(openMessage)}>위치 바꾸기</button>
              <button type="button" className="text-button" onClick={() => setDeleteStage("password")}>메시지 삭제</button>
            </div>
          )}
          {deleteStage === "password" && (
            <form className="delete-form" onSubmit={(event) => { event.preventDefault(); setError(""); setDeleteStage("confirm"); }}>
              <label className="field">삭제용 비밀번호
                <input autoFocus autoComplete="off" required type="password" maxLength={MAX_PASSWORD_LENGTH} value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} />
              </label>
              {error && <p className="error" role="alert">{error}</p>}
              <button type="submit" className="secondary">계속</button>
            </form>
          )}
          {deleteStage === "confirm" && (
            <div className="delete-form">
              <p>트리에서 이 메시지를 지울까요?</p>
              <div className="actions centered">
                <button type="button" className="secondary" disabled={busy} onClick={() => { setDeleteStage(undefined); setDeletePassword(""); }}>취소</button>
                <button type="button" className="primary" disabled={busy} onClick={removeMessage}>{busy ? "지우는 중…" : "삭제하기"}</button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {shareLink && (
        <Modal label="트리 공유하기" onDismiss={() => setShareLink("")}>
          <h2>트리 공유하기</h2>
          <label className="field share-field">이 링크를 보내 트리를 공유해 보세요.
            <input value={shareLink} readOnly onFocus={(event) => event.target.select()} />
          </label>
        </Modal>
      )}
      <footer className="site-credit">기획 및 제작: N</footer>
      <div className={`toast ${notice ? "toast-visible" : ""}`} role="status">{notice}</div>
    </main>
  );
}
