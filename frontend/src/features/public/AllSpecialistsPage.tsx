import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";

import { PublicShell } from "../patient/PublicShell";
import { SPECIALISTS, TITLE_GROUPS, type SpecialistProfile } from "./doctorTitles";
import { SKETCHES } from "./sketches";
import "./PublicInfoPages.css";
import "./AllSpecialistsPage.css";

const CARD_GAP = 16;

/** Horizontally scroll-snap rails of doctor cards with arrow + keyboard controls. */
function DoctorRail({
  category,
  title,
  doctors,
}: {
  category: string;
  title: string;
  doctors: SpecialistProfile[];
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const syncEdges = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const maxScroll = track.scrollWidth - track.clientWidth;
    const start = track.scrollLeft <= 4;
    const end = track.scrollLeft >= maxScroll - 4;
    setEdges((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  }, []);

  useEffect(() => {
    syncEdges();
  }, [doctors, syncEdges]);

  const scrollByCard = (direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track || typeof track.scrollBy !== "function") return;
    const card = track.querySelector<HTMLElement>(".specialist-panel-card");
    const step = card ? card.offsetWidth + CARD_GAP : track.clientWidth * 0.8;
    track.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  const onTrackKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      scrollByCard(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      scrollByCard(-1);
    }
  };

  return (
    <div className="specialist-panel-doctors">
      <div className="specialist-panel-doctors-head">
        <h3>{title}</h3>
        <div className="specialist-rail-controls">
          <button
            type="button"
            aria-label="Previous doctor"
            disabled={edges.start}
            onClick={() => scrollByCard(-1)}
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Next doctor"
            disabled={edges.end}
            onClick={() => scrollByCard(1)}
          >
            →
          </button>
        </div>
      </div>
      <div
        ref={trackRef}
        className="specialist-panel-cards"
        role="region"
        aria-label={`${category} doctors`}
        tabIndex={0}
        onKeyDown={onTrackKeyDown}
        onScroll={syncEdges}
      >
        {doctors.map((doctor, index) => (
          <article
            key={doctor.id}
            className="specialist-panel-card"
            style={{ "--card-index": index } as CSSProperties}
          >
            <img src={doctor.image} alt="" aria-hidden="true" />
            <div className="specialist-panel-card-body">
              <h4>{doctor.name}</h4>
              <p className="specialist-panel-meta">
                {doctor.gender} · {doctor.years} years experience
              </p>
              <p>{doctor.description}</p>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export function AllSpecialistsPage() {
  const [search, setSearch] = useState("");
  const [activeGroup, setActiveGroup] = useState(0);
  const [activeTitles, setActiveTitles] = useState<Record<string, string>>(() =>
    Object.fromEntries(TITLE_GROUPS.map((group) => [group.category, group.titles[0]])),
  );
  const [revealedGroups, setRevealedGroups] = useState<Set<string>>(() => new Set());
  const panelRefs = useRef<Record<string, HTMLElement | null>>({});

  const slug = (value: string) =>
    value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return SPECIALISTS;
    return SPECIALISTS.filter((doctor) =>
      [doctor.name, doctor.title, doctor.category].some((value) =>
        value.toLowerCase().includes(query),
      ),
    );
  }, [search]);

  // Cross-browser panel reveal: replaces the Chromium-only `animation-timeline: view()`.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setRevealedGroups(new Set(TITLE_GROUPS.map((group) => group.category)));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const category = (entry.target as HTMLElement).dataset.groupCategory;
          if (!category) return;
          setRevealedGroups((current) => {
            if (current.has(category)) return current;
            const next = new Set(current);
            next.add(category);
            return next;
          });
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.12 },
    );
    Object.values(panelRefs.current).forEach((element) => {
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, [filtered]);

  const goToGroup = (index: number) => {
    const target = Math.min(TITLE_GROUPS.length - 1, Math.max(0, index));
    setActiveGroup(target);
    document.getElementById(`group-${slug(TITLE_GROUPS[target].category)}`)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (["ArrowRight", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      goToGroup(activeGroup + 1);
    } else if (["ArrowLeft", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      goToGroup(activeGroup - 1);
    }
  };

  return (
    <div className="vita-home vita-all-specialists">
      <PublicShell>
        <section className="vita-info-hero" aria-labelledby="specialists-index-title">
          <div className="vita-info-copy">
            <p className="vita-home-eyebrow">Vita HealthCare directory</p>
            <h1 id="specialists-index-title">All specialists</h1>
            <p>
              Here is the list of doctor titles found in a high-end hospital. Every department
              lists its doctors in a horizontal rail — scroll sideways, use the arrows, or press
              the left and right arrow keys.
            </p>
            <label className="specialists-search" htmlFor="specialists-search">
              <span className="sr-only">Search specialists</span>
              <input
                id="specialists-search"
                type="search"
                value={search}
                placeholder="Search by doctor, title or department"
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <div className="specialists-group-nav" aria-label="Department navigation">
              <button
                type="button"
                aria-label="Previous department"
                onClick={() => goToGroup(activeGroup - 1)}
              >
                ←
              </button>
              <span aria-live="polite">
                {activeGroup + 1} / {TITLE_GROUPS.length}
              </span>
              <button
                type="button"
                aria-label="Next department"
                onClick={() => goToGroup(activeGroup + 1)}
              >
                →
              </button>
            </div>
          </div>
          <div className="vita-info-visual" aria-hidden="true">
            <img src={SKETCHES.palmLeafScholars} alt="" />
          </div>
        </section>

        <section className="vita-editorial-strip" aria-hidden="true">
          <article className="vita-editorial-vignette">
            <div className="vita-editorial-vignette-copy">
              <h3>Dedicated Clinical Leadership</h3>
              <p>Seven hospital divisions aligned around clear, timely consultations.</p>
            </div>
            <img src={SKETCHES.womanProfileBust} alt="" />
          </article>
          <article className="vita-editorial-vignette vita-editorial-vignette--dark">
            <div className="vita-editorial-vignette-copy">
              <h3>Evidence-Led Practice</h3>
              <p>Experienced physicians collaborating across diagnostics, triage, and recovery.</p>
            </div>
            <img src={SKETCHES.vaidyaProfileBust} alt="" />
          </article>
        </section>

        <div className="specialist-panels" tabIndex={0} onKeyDown={onPanelKeyDown}>
          {TITLE_GROUPS.map((group, index) => {
            const groupDoctors = filtered.filter((doctor) => doctor.category === group.category);
            if (groupDoctors.length === 0) return null;
            const titlesWithDoctors = group.titles.filter((title) =>
              groupDoctors.some((doctor) => doctor.title === title),
            );
            const requestedTitle = activeTitles[group.category] ?? group.titles[0];
            const activeTitle = titlesWithDoctors.includes(requestedTitle)
              ? requestedTitle
              : titlesWithDoctors[0];
            const shownDoctors = groupDoctors.filter((doctor) => doctor.title === activeTitle);
            const revealed = revealedGroups.has(group.category);
            return (
              <section
                key={group.category}
                id={`group-${slug(group.category)}`}
                ref={(element) => {
                  if (element) panelRefs.current[group.category] = element;
                  else delete panelRefs.current[group.category];
                }}
                data-group-category={group.category}
                className={revealed ? "specialist-panel is-visible" : "specialist-panel"}
                style={{ "--panel-index": index, zIndex: index + 1 } as CSSProperties}
                aria-labelledby={`group-title-${slug(group.category)}`}
              >
                <div className="specialist-panel-head">
                  <span className="specialist-panel-num" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h2 id={`group-title-${slug(group.category)}`} className="specialist-panel-title">
                    {group.category}
                  </h2>
                  <span className="specialist-panel-count">
                    {groupDoctors.length} {groupDoctors.length === 1 ? "specialist" : "specialists"}
                  </span>
                </div>
                <div className="specialist-panel-body">
                  <div
                    className="specialist-panel-roles"
                    role="region"
                    aria-label={`${group.category} roles`}
                  >
                    {group.titles.map((title) => {
                      const count = groupDoctors.filter((doctor) => doctor.title === title).length;
                      if (count === 0) return null;
                      return (
                        <h3 key={title}>
                          <button
                            type="button"
                            aria-label={title}
                            className={title === activeTitle ? "is-active" : ""}
                            onClick={() =>
                              setActiveTitles((current) => ({ ...current, [group.category]: title }))
                            }
                          >
                            {title}
                            <span>{count}</span>
                          </button>
                        </h3>
                      );
                    })}
                  </div>
                  <DoctorRail
                    category={group.category}
                    title={activeTitle}
                    doctors={shownDoctors}
                  />
                </div>
              </section>
            );
          })}
        </div>

        {filtered.length === 0 ? (
          <p className="vita-home-directory-message" role="status">
            No specialists match “{search}”.
          </p>
        ) : null}
      </PublicShell>
    </div>
  );
}
