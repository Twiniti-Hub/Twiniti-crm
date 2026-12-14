import { translateLabel as t, useLanguage } from "../lib/i18n";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent
} from "@dnd-kit/core";
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import {
  defaultLanes,
  formatUpdatedAt,
  type BoardCard,
  type BoardLane,
  type BoardObjectType
} from "../lib/board";

type LaneState = {
  cards: BoardCard[];
  nextCursor: string | null;
  loading: boolean;
  count: number;
};

type Props = {
  objectType: BoardObjectType;
  detailPath: (id: string) => string;
  searchQuery: string;
  refreshKey?: number;
  viewId?: string | null;
};

function CardBody({ card, objectType }: { card: BoardCard; objectType: BoardObjectType }) {
  useLanguage();
  if (objectType === "contact") {
    return (
      <>
        <strong>{card.name}</strong>
        <small>{card.email}</small>
        <small>{card.primaryCompany?.name ?? t("No company")}</small>
        <small className="muted">{t("Updated")}{" "}{formatUpdatedAt(card.updatedAt)}</small>
      </>
    );
  }
  return (
    <>
      <strong>{card.name}</strong>
      <small>{card.domain ?? t("No domain")}</small>
      <small>{card.industry ?? t("No industry")} · {card.contactCount ?? 0}{" "}{t("contacts")}</small>
      <small className="muted">{t("Updated")}{" "}{formatUpdatedAt(card.updatedAt)}</small>
    </>
  );
}

function BoardCardItem({
  card,
  objectType,
  detailPath,
  lanes,
  onMove
}: {
  card: BoardCard;
  objectType: BoardObjectType;
  detailPath: (id: string) => string;
  lanes: BoardLane[];
  onMove: (card: BoardCard, laneId: string) => Promise<void>;
}) {
  useLanguage();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: card.id,
    data: { card }
  });
  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.4 : 1
  };
  const moveTargets = lanes.filter((lane) => lane.kind !== "other");

  return (
    <article ref={setNodeRef} style={style} className="kanban-card" {...listeners} {...attributes}>
      <div className="kanban-card-body">
        <Link to={detailPath(card.id)} onClick={(event) => event.stopPropagation()}>
          <CardBody card={card} objectType={objectType} />
        </Link>
      </div>
      <label className="kanban-move">{t("Move to…")}<select
          aria-label={`Move ${card.name}`}
          defaultValue=""
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => {
            const laneId = event.target.value;
            event.target.value = "";
            if (laneId) void onMove(card, laneId);
          }}
        >
          <option value="" disabled>{t("Select lane")}</option>
          {moveTargets.map((lane) => (
            <option key={lane.id} value={lane.id}>
              {lane.label}
            </option>
          ))}
        </select>
      </label>
    </article>
  );
}

function LaneColumn({
  lane,
  state,
  objectType,
  detailPath,
  lanes,
  onLoadMore,
  onMove
}: {
  lane: BoardLane;
  state: LaneState;
  objectType: BoardObjectType;
  detailPath: (id: string) => string;
  lanes: BoardLane[];
  onLoadMore: (laneId: string) => void;
  onMove: (card: BoardCard, laneId: string) => Promise<void>;
}) {
  useLanguage();
  const { setNodeRef, isOver } = useDroppable({ id: lane.id });
  return (
    <section ref={setNodeRef} className={`kanban-lane${isOver ? " is-over" : ""}`}>
      <header className="kanban-lane-header">
        <h3>{lane.label}</h3>
        <span className="pill">{state.count}</span>
      </header>
      <div className="kanban-lane-cards">
        {state.cards.map((card) => (
          <BoardCardItem
            key={card.id}
            card={card}
            objectType={objectType}
            detailPath={detailPath}
            lanes={lanes}
            onMove={onMove}
          />
        ))}
        {!state.cards.length && !state.loading ? (
          <p className="muted kanban-empty">No records in this lane.</p>
        ) : null}
        {state.loading ? <p className="muted">{t("Loading…")}</p> : null}
      </div>
      {state.nextCursor ? (
        <button className="secondary" type="button" onClick={() => onLoadMore(lane.id)} disabled={state.loading}>{t("Load more")}</button>
      ) : null}
    </section>
  );
}

export function KanbanBoard({ objectType, detailPath, searchQuery, refreshKey = 0, viewId = null }: Props) {
  useLanguage();
  const lanes = useMemo(() => defaultLanes(objectType), [objectType]);
  // System defaults are equivalent to omitting viewId on the API; treating them
  // as null avoids a full second board reload when the toolbar selects the default.
  const resolvedViewId = !viewId || viewId.startsWith("system-") ? null : viewId;
  const [laneState, setLaneState] = useState<Record<string, LaneState>>(() =>
    Object.fromEntries(lanes.map((lane) => [lane.id, { cards: [], nextCursor: null, loading: false, count: 0 }]))
  );
  const [error, setError] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<BoardCard | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );

  async function loadCounts(signal?: AbortSignal) {
    const params = new URLSearchParams({ objectType });
    if (searchQuery.trim()) params.set("query", searchQuery.trim());
    if (resolvedViewId) params.set("viewId", resolvedViewId);
    const res = await api(`/api/v1/boards/counts?${params.toString()}`, signal ? { signal } : undefined);
    if (signal?.aborted) return;
    const counts = (res.data ?? []) as { laneId: string; count: number }[];
    const metaLanes = (res.meta?.lanes as BoardLane[] | undefined) ?? lanes;
    setLaneState((current) => {
      const next = { ...current };
      for (const lane of metaLanes) {
        const count = counts.find((item) => item.laneId === lane.id)?.count ?? 0;
        next[lane.id] = { ...(next[lane.id] ?? { cards: [], nextCursor: null, loading: false, count: 0 }), count };
      }
      return next;
    });
  }

  async function loadLane(laneId: string, cursor?: string | null, append = false, signal?: AbortSignal) {
    setLaneState((current) => ({
      ...current,
      [laneId]: {
        ...(current[laneId] ?? { cards: [], nextCursor: null, loading: false, count: 0 }),
        loading: true,
        ...(append ? {} : { cards: [], nextCursor: null })
      }
    }));
    try {
      const params = new URLSearchParams({
        objectType,
        laneId,
        limit: "25"
      });
      if (searchQuery.trim()) params.set("query", searchQuery.trim());
      if (resolvedViewId) params.set("viewId", resolvedViewId);
      if (cursor) params.set("cursor", cursor);
      const res = await api(`/api/v1/boards/cards?${params.toString()}`, signal ? { signal } : undefined);
      if (signal?.aborted) {
        setLaneState((current) => ({
          ...current,
          [laneId]: { ...current[laneId], loading: false }
        }));
        return;
      }
      const cards = (res.data ?? []) as BoardCard[];
      const nextCursor = (res.meta?.nextCursor as string | null | undefined) ?? null;
      setLaneState((current) => ({
        ...current,
        [laneId]: {
          ...current[laneId],
          cards: append ? [...current[laneId].cards, ...cards] : cards,
          nextCursor,
          loading: false
        }
      }));
    } catch (err) {
      setLaneState((current) => ({
        ...current,
        [laneId]: { ...current[laneId], loading: false }
      }));
      if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
      throw err;
    }
  }

  async function reloadBoard(signal?: AbortSignal) {
    setError(null);
    setLaneState((current) =>
      Object.fromEntries(
        lanes.map((lane) => [
          lane.id,
          {
            cards: [],
            nextCursor: null,
            loading: true,
            count: current[lane.id]?.count ?? 0
          }
        ])
      )
    );
    try {
      await loadCounts(signal);
      if (signal?.aborted) return;
      const concurrency = 3;
      for (let index = 0; index < lanes.length; index += concurrency) {
        if (signal?.aborted) return;
        const batch = lanes.slice(index, index + concurrency);
        await Promise.all(batch.map((lane) => loadLane(lane.id, null, false, signal)));
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
      setError(err instanceof Error ? err.message : "Failed to load board");
      setLaneState((current) =>
        Object.fromEntries(
          Object.entries(current).map(([laneId, state]) => [laneId, { ...state, loading: false }])
        )
      );
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void reloadBoard(controller.signal);
    return () => controller.abort();
  }, [objectType, searchQuery, refreshKey, resolvedViewId]);

  async function moveCard(card: BoardCard, laneId: string) {
    setError(null);
    const previous = laneState;
    const fromLaneId = Object.keys(laneState).find((id) => laneState[id].cards.some((item) => item.id === card.id));
    if (!fromLaneId || fromLaneId === laneId) return;

    setLaneState((current) => {
      const next = { ...current };
      next[fromLaneId] = {
        ...next[fromLaneId],
        cards: next[fromLaneId].cards.filter((item) => item.id !== card.id),
        count: Math.max(0, next[fromLaneId].count - 1)
      };
      next[laneId] = {
        ...next[laneId],
        cards: [{ ...card }, ...next[laneId].cards],
        count: next[laneId].count + 1
      };
      return next;
    });

    try {
      await api("/api/v1/boards/move", {
        method: "POST",
        body: JSON.stringify({
          objectType,
          recordId: card.id,
          laneId,
          version: card.version,
          ...(resolvedViewId ? { viewId: resolvedViewId } : {})
        })
      });
      await reloadBoard();
    } catch (err) {
      setLaneState(previous);
      setError(err instanceof Error ? err.message : "Move failed");
    }
  }

  function onDragStart(event: DragStartEvent) {
    const card = event.active.data.current?.card as BoardCard | undefined;
    setActiveCard(card ?? null);
  }

  async function onDragEnd(event: DragEndEvent) {
    setActiveCard(null);
    const card = event.active.data.current?.card as BoardCard | undefined;
    const overId = event.over?.id ? String(event.over.id) : null;
    if (!card || !overId) return;
    const targetLane = lanes.find((lane) => lane.id === overId);
    if (!targetLane || targetLane.kind === "other") return;
    await moveCard(card, targetLane.id);
  }

  return (
    <div className="kanban-board-wrap">
      {error ? <div className="banner error">{error}</div> : null}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragEnd={(event) => {
          void onDragEnd(event);
        }}
      >
        <div className="kanban-board" role="list">
          {lanes.map((lane) => (
            <LaneColumn
              key={lane.id}
              lane={lane}
              state={laneState[lane.id] ?? { cards: [], nextCursor: null, loading: false, count: 0 }}
              objectType={objectType}
              detailPath={detailPath}
              lanes={lanes}
              onLoadMore={(laneId) => {
                const cursor = laneState[laneId]?.nextCursor;
                void loadLane(laneId, cursor, true).catch((err) => {
                  setError(err instanceof Error ? err.message : "Failed to load more");
                });
              }}
              onMove={moveCard}
            />
          ))}
        </div>
        <DragOverlay>
          {activeCard ? (
            <article className="kanban-card is-dragging">
              <CardBody card={activeCard} objectType={objectType} />
            </article>
          ) : null}
        </DragOverlay>
      </DndContext>
      <p className="muted kanban-hint">
        Drag cards between lanes, or use Move to… on a card. Other is read-only for unknown imported values.
      </p>
    </div>
  );
}

export function BoardSearchBar({
  value,
  appliedValue = "",
  onChange,
  onApply,
  onClear
}: {
  value: string;
  appliedValue?: string;
  onChange: (value: string) => void;
  onApply: () => void;
  onClear: () => void;
}) {
  useLanguage();
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    onApply();
  }
  const canClear = Boolean(value.trim() || appliedValue.trim());
  return (
    <form className="kanban-toolbar" onSubmit={onSubmit}>
      <label className="filter-field">{t("Search board")}<input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t("Filter by name, email, phone, company, or domain")}
        />
      </label>
      <button className="secondary" type="submit">{t("Apply")}</button>
      <button className="secondary" type="button" onClick={onClear} disabled={!canClear}>{t("Clear")}</button>
      {appliedValue.trim() ? <span className="muted">Filtered by “{appliedValue.trim()}”</span> : null}
    </form>
  );
}
