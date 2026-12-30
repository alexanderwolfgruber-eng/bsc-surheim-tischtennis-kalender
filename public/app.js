
/* =========================================
   BSC SURHEIM – SPIELPLAN & ÜBERBLICK
   ========================================= */

const state = {
  events: [],
  feeds: [],
  selected: new Set(),
  date: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  page: "overview",
  homeOnly: false,
  appointmentFilter: "upcoming",
  loading: false
};

const $ = id => document.getElementById(id);

const fmtMonth = new Intl.DateTimeFormat("de-DE", {
  month: "long",
  year: "numeric"
});

const fmtDate = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "2-digit",
  month: "long"
});

const fmtShortDate = new Intl.DateTimeFormat("de-DE", {
  day: "2-digit",
  month: "2-digit"
});

const fmtTime = new Intl.DateTimeFormat("de-DE", {
  hour: "2-digit",
  minute: "2-digit"
});

/* =========================================
   DATUMSFUNKTIONEN
   ========================================= */

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function sameDay(a, b) {
  return dateKey(a) === dateKey(b);
}

function parseEventDate(value) {
  if (!value) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  return new Date(value);
}

function getEventStart(e) {
  return parseEventDate(e.start);
}

function getEventEnd(e) {
  const start = getEventStart(e);
  if (!start) return null;

  if (!e.end) {
    const nextDay = new Date(start);
    nextDay.setDate(nextDay.getDate() + 1);
    return nextDay;
  }

  return parseEventDate(e.end);
}

function getEventTimeLabel(e) {
  const start = getEventStart(e);
  if (!start) return "";

  if (e.allDay) {
    return "Ganztägig";
  }

  const startTime = fmtTime.format(start);
  const end = e.end ? getEventEnd(e) : null;

  if (
    !end ||
    Number.isNaN(end.getTime()) ||
    !sameDay(start, end)
  ) {
    return `${startTime} Uhr`;
  }

  const endTime = fmtTime.format(end);
  return `${startTime}–${endTime} Uhr`;
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function isUpcoming(e) {
  const start = getEventStart(e);

  if (!start || Number.isNaN(start.getTime())) {
    return false;
  }

  if (e.allDay) {
    return start >= startOfToday();
  }

  return start >= new Date();
}

function isPast(e) {
  const start = getEventStart(e);

  if (!start || Number.isNaN(start.getTime())) {
    return false;
  }

  if (e.allDay) {
    const end = getEventEnd(e);
    return end ? end <= startOfToday() : start < startOfToday();
  }

  return start < new Date();
}

function eventOccursOnDay(e, day) {
  const start = getEventStart(e);

  if (!start || Number.isNaN(start.getTime())) {
    return false;
  }

  if (!e.allDay) {
    return sameDay(start, day);
  }

  const end = getEventEnd(e);

  if (!end || Number.isNaN(end.getTime())) {
    return sameDay(start, day);
  }

  return day >= start && day < end;
}

function eventDateLabel(e) {
  const start = getEventStart(e);
  const end = getEventEnd(e);

  if (!start) return "";

  if (!e.allDay || !end) {
    return fmtDate.format(start);
  }

  const lastDay = new Date(end);
  lastDay.setDate(lastDay.getDate() - 1);

  if (sameDay(start, lastDay)) {
    return fmtDate.format(start);
  }

  return `${fmtDate.format(start)} bis ${fmtShortDate.format(lastDay)}`;
}

function sortEvents(events, descending = false) {
  return [...events].sort((a, b) => {
    const difference = getEventStart(a) - getEventStart(b);
    return descending ? -difference : difference;
  });
}

/* =========================================
   HTML SICHER AUSGEBEN
   ========================================= */

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

/* =========================================
   MANNSCHAFTEN UND FEEDS
   ========================================= */

function isMyTischtennisEvent(event) {
  const feed = state.feeds.find(
    f => f.id === event.sourceId
  );

  return (
    event.provider === "mytischtennis" ||
    feed?.provider === "mytischtennis" ||
    ["herren1", "herren2", "herren3", "jugend1", "jugend2"]
      .includes(event.sourceId)
  );
}

function getFeedGroup(feed) {
  const identifier = `${feed.id || ""} ${feed.name || ""}`
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]/g, "");

  if (identifier.includes("jugend")) {
    return "youth";
  }

  if (identifier.includes("herren")) {
    return "men";
  }

  return null;
}

function getFeedsByGroup(group) {
  return state.feeds.filter(feed => getFeedGroup(feed) === group);
}

function getFeedName(id) {
  return state.feeds.find(f => f.id === id)?.name || "BSC Surheim";
}

function getFeedColor(id) {
  return state.feeds.find(f => f.id === id)?.color || "#94a3b8";
}

/* =========================================
   HEIM- UND AUSWÄRTSSPIELE
   ========================================= */

function isHome(event) {
  const title = (event.title || "").trim();
  const location = (event.location || "").trim();

  const separators = [
    /\s+vs\.?\s+/i,
    /\s+gegen\s+/i,
    /\s+-\s+/,
    /\s+:\s+/
  ];

  for (const separator of separators) {
    const sides = title.split(separator);

    if (sides.length >= 2) {
      const homeTeam = sides[0].trim();

      return /^BSC\s+Surheim(?:\s+(?:II|III|IV|V))?$/i.test(homeTeam);
    }
  }

  return /grundschule\s+haslach/i.test(location);
}

function getMatchBadge(event) {
  if (!isMyTischtennisEvent(event)) {
    return "";
  }

  const label = isHome(event)
    ? "HEIMSPIEL"
    : "AUSWÄRTSSPIEL";

  return `
    <span class="match-badge">
      ${label}
    </span>
  `;
}

/* =========================================
   ERGEBNISANZEIGE
   ========================================= */

/* Ergebnis steht als "Heim:Gast" */
function isWin(event) {
  const [home, away] = String(event.result || "").split(":").map(Number);
  return isHome(event) ? home > away : away > home;
}

function renderMatchResult(event) {
  if (
    !isMyTischtennisEvent(event) ||
    !isPast(event) ||
    !event.result
  ) {
    return "";
  }

  return `
    <div
      class="match-result"
      style="
        display:inline-flex;
        align-items:center;
        gap:7px;
        margin-top:10px;
        padding:7px 12px;
        border-radius:8px;
        background:#ecfdf5;
        color:#166534;
        font-size:14px;
        font-weight:700;
      "
    >
      <span>${isWin(event) ? "🏆 SIEG" : "ERGEBNIS"}</span>
      <span style="font-size:17px;">
        ${escapeHTML(event.result)}
      </span>
    </div>
  `;
}

/* =========================================
   GOOGLE MAPS
   ========================================= */

function googleMapsUrl(location) {
  if (!location || !location.trim()) return "";

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.trim())}`;
}

function renderMapsLink(location) {
  if (!location || !location.trim()) return "";

  return `
    <a
      class="maps-link"
      href="${escapeHTML(googleMapsUrl(location))}"
      target="_blank"
      rel="noopener noreferrer"
    >
      ↗ Route öffnen
    </a>
  `;
}

/* =========================================
   FILTERUNG
   ========================================= */

function matchesFilters(event) {
  const selected = state.selected.has(event.sourceId);

  const homeMatch =
    !state.homeOnly ||
    !isMyTischtennisEvent(event) ||
    isHome(event);

  return selected && homeMatch;
}

function getUpcomingMyTischtennisEvents() {
  return sortEvents(
    state.events.filter(e =>
      isUpcoming(e) &&
      isMyTischtennisEvent(e)
    )
  );
}

function getPastMyTischtennisEvents() {
  return sortEvents(
    state.events.filter(e =>
      isPast(e) &&
      isMyTischtennisEvent(e)
    ),
    true
  );
}

function getUpcomingEvents() {
  return sortEvents(
    state.events.filter(e =>
      isUpcoming(e) && matchesFilters(e)
    )
  );
}

function getPastEvents() {
  return sortEvents(
    state.events.filter(e =>
      isPast(e) && matchesFilters(e)
    ),
    true
  );
}

function getAppointmentEvents() {
  if (state.appointmentFilter === "past") {
    return getPastEvents();
  }

  if (state.appointmentFilter === "all") {
    return sortEvents(
      state.events.filter(matchesFilters)
    );
  }

  return getUpcomingEvents();
}

function getAllUpcomingEvents() {
  return sortEvents(
    state.events.filter(isUpcoming)
  );
}

function getMonthEvents() {
  const monthStart = new Date(
    state.date.getFullYear(),
    state.date.getMonth(),
    1
  );

  const monthEnd = new Date(
    state.date.getFullYear(),
    state.date.getMonth() + 1,
    1
  );

  return sortEvents(
    state.events.filter(e => {
      if (!matchesFilters(e)) return false;

      const start = getEventStart(e);
      const end = getEventEnd(e);

      if (!start || Number.isNaN(start.getTime())) {
        return false;
      }

      return e.allDay
        ? start < monthEnd && end > monthStart
        : start >= monthStart && start < monthEnd;
    })
  );
}

/* =========================================
   WOCHENZEITRAUM
   MONTAG BIS SONNTAG
   ========================================= */

function getCurrentWeek() {
  const today = startOfToday();
  const monday = new Date(today);
  const offset = (today.getDay() + 6) % 7;

  monday.setDate(today.getDate() - offset);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 7);

  return { monday, sunday };
}

function getWeekEvents() {
  const { monday, sunday } = getCurrentWeek();

  return getUpcomingMyTischtennisEvents().filter(e => {
    const start = getEventStart(e);
    return start >= monday && start < sunday;
  });
}

/* =========================================
   SEITENNAVIGATION
   ========================================= */

function setPage(page) {
  state.page = page;

  $("overview-page").hidden = page !== "overview";
  $("appointments-page").hidden = page !== "appointments";
  $("calendar-page").hidden = page !== "calendar";

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  const titles = {
    overview: "Überblick",
    appointments: "Termine",
    calendar: "Kalender"
  };

  $("page-title").textContent = titles[page];

  render();

  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    setPage(button.dataset.page);
  });
});

/* =========================================
   MANNSCHAFTSÜBERSICHT
   ========================================= */

function renderTeamOverview() {
  const container = $("team-overview");

  if (!state.feeds.length) {
    container.innerHTML = `
      <div class="empty">
        <strong>Keine Mannschaften verfügbar</strong>
        <span>Die Kalenderdaten werden geladen.</span>
      </div>
    `;
    return;
  }

  const teamFeeds = state.feeds.filter(feed =>
    getFeedGroup(feed) === "men" ||
    getFeedGroup(feed) === "youth"
  );

  container.innerHTML = teamFeeds.map(feed => {
    const count = state.events.filter(e =>
      e.sourceId === feed.id &&
      isUpcoming(e) &&
      isMyTischtennisEvent(e)
    ).length;

    return `
      <button
        class="team-overview-item"
        data-team="${escapeHTML(feed.id)}"
      >
        <span
          class="team-color"
          style="--team:${escapeHTML(feed.color)}"
        ></span>

        <span class="team-name">
          ${escapeHTML(feed.name)}
        </span>

        <span class="team-count">
          ${count} ${count === 1 ? "Spiel" : "Spiele"}
        </span>

        <span class="team-arrow">›</span>
      </button>
    `;
  }).join("");

  container.querySelectorAll("[data-team]").forEach(button => {
    button.addEventListener("click", () => {
      const id = button.dataset.team;

      state.selected.clear();
      state.selected.add(id);
      state.homeOnly = false;
      state.appointmentFilter = "upcoming";

      renderFilters();
      renderAppointmentFilter();
      setPage("appointments");
    });
  });
}

/* =========================================
   ERFOLGREICHSTE MANNSCHAFT
   ========================================= */

/*
   Das Ergebnisformat lautet:
   Heim:Auswärts

   Die Mannschaftsseite wird anhand des Spieltitels
   ermittelt. Dadurch werden Heim- und Auswärtsspiele
   korrekt ausgewertet.
*/

function getMatchOutcome(event) {
  const result = String(event.result || "").match(
    /^\s*(\d+)\s*:\s*(\d+)\s*$/
  );

  if (!result) return null;

  const title = String(event.title || "").trim();

  const separators = [
    /\s+vs\.?\s+/i,
    /\s+gegen\s+/i,
    /\s+-\s+/,
    /\s+:\s+/
  ];

  let sides = null;

  for (const separator of separators) {
    const split = title.split(separator);

    if (split.length >= 2) {
      sides = split;
      break;
    }
  }

  if (!sides) return null;

  const isBscTeam = side =>
    /^BSC\s+Surheim(?:\s+(?:II|III|IV|V))?$/i.test(side.trim());

  const bscIsHome = isBscTeam(sides[0]);
  const bscIsAway = isBscTeam(sides[1]);

  // Nur Spiele berücksichtigen, bei denen BSC
  // eindeutig als eine der beiden Mannschaften erkannt wird.
  if (bscIsHome === bscIsAway) return null;

  const homeScore = Number(result[1]);
  const awayScore = Number(result[2]);

  const bscScore = bscIsHome
    ? homeScore
    : awayScore;

  const opponentScore = bscIsHome
    ? awayScore
    : homeScore;

  if (bscScore > opponentScore) return "win";
  if (bscScore < opponentScore) return "loss";

  return "draw";
}

function renderBestTeam() {
  const container = $("best-team");

  if (!container) return;

  if (!state.feeds.length) {
    container.innerHTML = `
      <div class="empty">
        <strong>Mannschaften werden geladen</strong>
        <span>Die Auswertung erscheint, sobald die Kalenderdaten verfügbar sind.</span>
      </div>
    `;
    return;
  }

  const teams = state.feeds.filter(feed =>
    getFeedGroup(feed) === "men" ||
    getFeedGroup(feed) === "youth"
  );

  const statistics = teams.map(feed => {
    const matches = state.events.filter(event =>
      event.sourceId === feed.id &&
      isMyTischtennisEvent(event) &&
      event.result
    );

    const stats = {
      id: feed.id,
      name: feed.name,
      color: feed.color || "#94a3b8",
      wins: 0,
      losses: 0,
      draws: 0,
      played: 0
    };

    matches.forEach(event => {
      const outcome = getMatchOutcome(event);

      if (!outcome) return;

      stats.played++;

      if (outcome === "win") {
        stats.wins++;
      } else if (outcome === "loss") {
        stats.losses++;
      } else if (outcome === "draw") {
        stats.draws++;
      }
    });

    stats.percentage = stats.played
      ? stats.wins / stats.played * 100
      : 0;

    return stats;
  })
  .filter(team => team.played > 0)
  .sort((a, b) =>
    b.percentage - a.percentage ||
    b.wins - a.wins ||
    b.played - a.played
  );

  if (!statistics.length) {
    container.innerHTML = `
      <div class="empty">
        <strong>Noch keine Spielergebnisse vorhanden</strong>
        <span>Sobald abgeschlossene Spiele mit Ergebnissen geladen wurden, erscheint hier die erfolgreichste Mannschaft.</span>
      </div>
    `;
    return;
  }

  const best = statistics[0];

  const percentage = best.percentage.toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  });

  container.innerHTML = `
    <div class="best-team-card">

      <div
        class="best-team-color"
        style="--team:${escapeHTML(best.color)}"
      ></div>

      <div class="best-team-content">

        <div class="best-team-topline">
          <span class="best-team-label">
            AKTUELL ERFOLGREICHSTE MANNSCHAFT
          </span>

          <span class="best-team-trophy">🏆</span>
        </div>

        <span class="best-team-name">
          ${escapeHTML(best.name)}
        </span>

        <div class="best-team-stats">
          <span>
            <strong>${best.wins}</strong> Siege
          </span>

          <span>
            <strong>${best.draws}</strong> Unentschieden
          </span>

          <span>
            <strong>${best.losses}</strong> Niederlagen
          </span>
        </div>

        <div class="best-team-rate">
          <span>Siegquote</span>
          <strong>${percentage} %</strong>
        </div>

        <div class="best-team-progress">
          <span style="width:${Math.max(0, Math.min(100, best.percentage))}%"></span>
        </div>

        <div class="best-team-caption">
          ${best.played} ausgewertete ${best.played === 1 ? "Begegnung" : "Begegnungen"}
        </div>

      </div>
    </div>
  `;
}

/* =========================================
   NÄCHSTES HEIMSPIEL
   ========================================= */

function getNextHomeMatch() {
  return sortEvents(
    state.events.filter(event =>
      isUpcoming(event) &&
      isMyTischtennisEvent(event) &&
      isHome(event)
    )
  )[0] || null;
}

function renderNextHomeMatch() {
  const container = $("next-home-match");
  const event = getNextHomeMatch();

  if (!event) {
    container.innerHTML = `
      <div class="empty">
        <strong>Aktuell kein kommendes Heimspiel</strong>
        <span>Sobald ein neues Heimspiel feststeht, erscheint es hier.</span>
      </div>
    `;
    return;
  }

  const start = getEventStart(event);
  const date = fmtDate.format(start);
  const time = getEventTimeLabel(event);

  const location = event.location
    ? `
      <div class="event-location">
        <span>📍</span>
        <span>${escapeHTML(event.location)}</span>
      </div>
    `
    : "";

  container.innerHTML = `
    <article
      class="modern-event-card"
      style="--event-color:${escapeHTML(event.color || "#94a3b8")}"
    >
      <div class="event-color-bar"></div>

      <div class="details">
        <div class="event-card-top">
          <div class="event-team">
            ${escapeHTML(event.source || getFeedName(event.sourceId))}
          </div>

          <span class="match-badge">NÄCHSTES HEIMSPIEL</span>
        </div>

        <strong class="event-title">
          ${escapeHTML(event.title)}
        </strong>

        <div class="event-meta">
          <span class="event-date">
            ◷ ${escapeHTML(date)} · ${escapeHTML(time)}
          </span>
        </div>

        ${location}
      </div>
    </article>
  `;
}

/* =========================================
   WOCHENÜBERSICHT
   ========================================= */

function renderWeekOverview() {
  const container = $("week-events");
  const { monday, sunday } = getCurrentWeek();

  const lastDay = new Date(sunday);
  lastDay.setDate(lastDay.getDate() - 1);

  $("week-range").textContent =
    `${fmtShortDate.format(monday)} – ${fmtShortDate.format(lastDay)}`;

  const events = getWeekEvents();

  if (!events.length) {
    container.innerHTML = `
      <div class="empty">
        <strong>Diese Woche stehen keine Spiele an.</strong>
        <span>Hier erscheinen automatisch die nächsten Begegnungen.</span>
      </div>
    `;
    return;
  }

  container.innerHTML = events.map(e => {
    const start = getEventStart(e);
    const date = fmtShortDate.format(start);
    const time = getEventTimeLabel(e);

    return `
      <article class="week-event">
        <div
          class="week-color"
          style="--event-color:${escapeHTML(e.color || "#94a3b8")}"
        ></div>

        <div class="week-content">
          <div class="week-main">
            <div class="week-team">
              ${escapeHTML(e.source || getFeedName(e.sourceId))}
            </div>

            <div class="week-title">
              ${escapeHTML(e.title)}
            </div>
          </div>

          <div class="week-date">
            ${date}
            <small>${escapeHTML(time)}</small>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

/* =========================================
   ÜBERBLICK RENDERN
   ========================================= */

function renderOverview() {
  const allUpcoming = getUpcomingMyTischtennisEvents();
  const allPast = getPastMyTischtennisEvents();

  $("total-upcoming").textContent = allUpcoming.length;
  $("total-week").textContent = allPast.length;

  renderNextHomeMatch();
  renderWeekOverview();
  renderTeamOverview();
  renderBestTeam();
}

$("stat-upcoming").addEventListener("click", () => {
  state.selected = new Set(
    state.feeds
      .filter(f => isMyTischtennisEvent({ sourceId: f.id }))
      .map(f => f.id)
  );

  state.homeOnly = false;
  state.appointmentFilter = "upcoming";

  renderFilters();
  renderAppointmentFilter();
  setPage("appointments");
});

$("stat-week").addEventListener("click", () => {
  state.selected = new Set(
    state.feeds
      .filter(f => isMyTischtennisEvent({ sourceId: f.id }))
      .map(f => f.id)
  );

  state.homeOnly = false;
  state.appointmentFilter = "past";

  renderFilters();
  renderAppointmentFilter();
  setPage("appointments");
});

/* =========================================
   MANNSCHAFTSFILTER
   ========================================= */

function renderFilterContainer(containerId, prefix) {
  const container = $(containerId);

  container.innerHTML = state.feeds.map(feed => `
    <button
      class="team-chip ${state.selected.has(feed.id) ? "" : "off"}"
      data-id="${escapeHTML(feed.id)}"
      style="--team:${escapeHTML(feed.color)}"
      aria-pressed="${state.selected.has(feed.id)}"
    >
      <span class="swatch"></span>
      ${escapeHTML(feed.name)}
    </button>
  `).join("");

  container.querySelectorAll("button").forEach(button => {
    button.addEventListener("click", () => {
      const id = button.dataset.id;

      if (state.selected.has(id)) {
        state.selected.delete(id);
      } else {
        state.selected.add(id);
      }

      renderFilters();
      render();
    });
  });
}

function updateGroupFilters(prefix) {
  const allSelected =
    state.feeds.length > 0 &&
    state.feeds.every(feed => state.selected.has(feed.id));

  const menFeeds = getFeedsByGroup("men");
  const youthFeeds = getFeedsByGroup("youth");

  const menSelected =
    menFeeds.length > 0 &&
    menFeeds.every(feed => state.selected.has(feed.id)) &&
    state.selected.size === menFeeds.length;

  const youthSelected =
    youthFeeds.length > 0 &&
    youthFeeds.every(feed => state.selected.has(feed.id)) &&
    state.selected.size === youthFeeds.length;

  $(`${prefix}group-all`).classList.toggle("active", allSelected);
  $(`${prefix}group-men`).classList.toggle("active", menSelected);
  $(`${prefix}group-youth`).classList.toggle("active", youthSelected);

  $(`${prefix}group-men`).disabled = menFeeds.length === 0;
  $(`${prefix}group-youth`).disabled = youthFeeds.length === 0;
}

function renderFilters() {
  renderFilterContainer("team-filters", "");
  renderFilterContainer("cal-team-filters", "");

  updateGroupFilters("");
  updateGroupFilters("cal-");

  $("home-only").classList.toggle("active", state.homeOnly);
  $("cal-home-only").classList.toggle("active", state.homeOnly);

  const label = state.homeOnly
    ? "Alle Spiele anzeigen"
    : "Nur Heimspiele";

  $("home-only").textContent = label;
  $("cal-home-only").textContent = label;

  $("legend").innerHTML = state.feeds
    .filter(f => state.selected.has(f.id))
    .map(f => `
      <span class="legend-item" style="--team:${escapeHTML(f.color)}">
        <i></i>
        ${escapeHTML(f.name)}
      </span>
    `).join("");
}

function setGroupSelection(group) {
  if (group === "all") {
    state.feeds.forEach(feed => {
      state.selected.add(feed.id);
    });
  } else {
    state.selected.clear();

    getFeedsByGroup(group).forEach(feed => {
      state.selected.add(feed.id);
    });
  }

  renderFilters();
  render();
}

/* =========================================
   FILTER – KOMMENDE / VERGANGENE / ALLE
   ========================================= */

function renderAppointmentFilter() {
  const container = $("appointment-filter");

  if (!container) return;

  const options = [
    { id: "upcoming", label: "Kommende" },
    { id: "past", label: "Vergangene" },
    { id: "all", label: "Alle" }
  ];

  container.innerHTML = options.map(option => `
    <button
      type="button"
      class="appointment-filter-button ${state.appointmentFilter === option.id ? "active" : ""}"
      data-appointment-filter="${option.id}"
      aria-pressed="${state.appointmentFilter === option.id}"
    >
      ${option.label}
    </button>
  `).join("");

  container.querySelectorAll("[data-appointment-filter]").forEach(button => {
    button.addEventListener("click", () => {
      state.appointmentFilter = button.dataset.appointmentFilter;

      renderAppointmentFilter();
      render();
    });
  });
}

/* =========================================
   GRUPPENFILTER – TERMINE
   ========================================= */

$("group-all").addEventListener("click", () => setGroupSelection("all"));
$("group-men").addEventListener("click", () => setGroupSelection("men"));
$("group-youth").addEventListener("click", () => setGroupSelection("youth"));

/* =========================================
   GRUPPENFILTER – KALENDER
   ========================================= */

$("cal-group-all").addEventListener("click", () => setGroupSelection("all"));
$("cal-group-men").addEventListener("click", () => setGroupSelection("men"));
$("cal-group-youth").addEventListener("click", () => setGroupSelection("youth"));

/* =========================================
   ALLE MANNSCHAFTEN AN / AUS
   ========================================= */

function selectAllTeams() {
  state.feeds.forEach(feed => state.selected.add(feed.id));

  renderFilters();
  render();
}

function deselectAllTeams() {
  state.selected.clear();

  renderFilters();
  render();
}

$("all-on").addEventListener("click", selectAllTeams);
$("cal-all-on").addEventListener("click", selectAllTeams);

$("all-off").addEventListener("click", deselectAllTeams);
$("cal-all-off").addEventListener("click", deselectAllTeams);

/* =========================================
   NUR HEIMSPIELE
   ========================================= */

function toggleHomeOnly() {
  state.homeOnly = !state.homeOnly;

  renderFilters();
  render();
}

$("home-only").addEventListener("click", toggleHomeOnly);
$("cal-home-only").addEventListener("click", toggleHomeOnly);

/* =========================================
   TERMIN-KARTEN
   ========================================= */

function renderEventCard(e) {
  const dateText = e.allDay
    ? `Ganztägig · ${eventDateLabel(e)}`
    : getEventTimeLabel(e);

  const isMyTischtennis = isMyTischtennisEvent(e);
  const home = isMyTischtennis && isHome(e);

  const location = e.location
    ? `
      <div class="event-location">
        <span>📍</span>
        <span>${escapeHTML(e.location)}</span>
      </div>
    `
    : "";

  const mapsLink = isMyTischtennis && !home && !isPast(e)
    ? renderMapsLink(e.location)
    : "";

  const pastLabel = isPast(e)
    ? `<span class="past-event-label">VERGANGEN</span>`
    : "";

  return `
    <article
      class="modern-event-card"
      style="--event-color:${escapeHTML(e.color || "#94a3b8")}"
    >
      <div class="event-color-bar"></div>

      <div class="details">
        <div class="event-card-top">
          <div class="event-team">
            ${escapeHTML(e.source || getFeedName(e.sourceId))}
          </div>

          ${getMatchBadge(e)}
          ${pastLabel}
        </div>

        <strong class="event-title">
          ${escapeHTML(e.title)}
        </strong>

        <div class="event-meta">
          <span class="event-date">
            ◷ ${escapeHTML(dateText)}
          </span>
        </div>

        ${renderMatchResult(e)}

        ${location}

        ${mapsLink ? `
          <div class="event-card-actions">
            ${mapsLink}
          </div>
        ` : ""}
      </div>
    </article>
  `;
}

/* =========================================
   DRUCKFUNKTION – TERMINLISTE
   ========================================= */

function getPrintFilterDescription() {
  const selectedFeeds = state.feeds.filter(feed =>
    state.selected.has(feed.id)
  );

  const teamNames = selectedFeeds.map(feed => feed.name);

  const teamText = teamNames.length
    ? teamNames.join(", ")
    : "Keine Mannschaft ausgewählt";

  const homeText = state.homeOnly
    ? "Nur Heimspiele"
    : "Heim- und Auswärtsspiele";

  const timeText = {
    upcoming: "Kommende Termine",
    past: "Vergangene Termine",
    all: "Alle Termine"
  }[state.appointmentFilter];

  return `${teamText} · ${homeText} · ${timeText}`;
}

function ensurePrintElements() {
  const page = $("appointments-page");
  const list = $("appointments-list");

  if (!page || !list) return;

  let printButton = $("print-list-button");

  if (!printButton) {
    printButton = document.createElement("button");

    printButton.id = "print-list-button";
    printButton.className = "text-button print-button";
    printButton.type = "button";
    printButton.textContent = "🖨 Drucken";

    printButton.addEventListener("click", () => {
      if (state.page !== "appointments") return;

      const events = getAppointmentEvents();

      if (!events.length) {
        alert("Es gibt keine Termine zum Drucken.");
        return;
      }

      ensurePrintElements();
      window.print();
    });

    const heading =
      $("appointments-heading") ||
      page.querySelector(".appointments-heading");

    if (heading) {
      heading.appendChild(printButton);
    } else {
      page.insertBefore(printButton, list);
    }
  }

  let printHeader = $("print-header");

  if (!printHeader) {
    printHeader = document.createElement("div");
    printHeader.id = "print-header";
    printHeader.className = "print-header";

    list.parentNode.insertBefore(printHeader, list);
  }

  const currentDate = new Intl.DateTimeFormat("de-DE", {
    dateStyle: "long"
  }).format(new Date());

  printHeader.innerHTML = `
    <h1>BSC Surheim – Terminübersicht</h1>
    <p class="print-date">
      Ausgedruckt am ${escapeHTML(currentDate)}
    </p>
    <p class="print-filters">
      <strong>Aktive Filter:</strong>
      ${escapeHTML(getPrintFilterDescription())}
    </p>
  `;
}

/* =========================================
   TERMINLISTE
   ========================================= */

function renderAppointments() {
  const events = getAppointmentEvents();
  const container = $("appointments-list");

  const descriptions = {
    upcoming: "kommende",
    past: "vergangene",
    all: "gesamte"
  };

  const label = descriptions[state.appointmentFilter];

  $("appointments-description").textContent =
    `${events.length} ${label} ${events.length === 1 ? "Begegnung" : "Begegnungen"}`;

  ensurePrintElements();

  if (!events.length) {
    const message = {
      upcoming: "Keine kommenden Termine gefunden",
      past: "Keine vergangenen Termine gefunden",
      all: "Keine Termine gefunden"
    }[state.appointmentFilter];

    container.innerHTML = `
      <div class="empty">
        <strong>${message}</strong>
        <span>Ändere deine Filter oder schau später wieder vorbei.</span>
      </div>
    `;

    return;
  }

  let last = "";

  container.innerHTML = events.map(e => {
    const d = getEventStart(e);
    const key = dateKey(d);

    const heading = key !== last
      ? `<div class="list-day">${fmtDate.format(d)}</div>`
      : "";

    last = key;

    return heading + renderEventCard(e);
  }).join("");
}

/* =========================================
   MONATSKALENDER
   ========================================= */

let calendarEventLookup = new Map();

function eventChip(e, index) {
  const title = escapeHTML(e.title);

  return `
    <button
      type="button"
      class="event"
      data-event-index="${index}"
      title="${title} – Details anzeigen"
      aria-label="${title} – Details anzeigen"
      style="--event-color:${escapeHTML(e.color || "#94a3b8")}"
    >
      ${title}
    </button>
  `;
}

function renderMonth() {
  const year = state.date.getFullYear();
  const month = state.date.getMonth();

  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1);

  const mondayOffset = (first.getDay() + 6) % 7;
  start.setDate(1 - mondayOffset);

  const today = new Date();
  const events = getMonthEvents();

  calendarEventLookup = new Map();

  events.forEach((event, index) => {
    calendarEventLookup.set(String(index), event);
  });

  $("month-label").textContent = fmtMonth.format(state.date);

  const html = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
    .map(day => `<div class="weekday">${day}</div>`);

  for (let i = 0; i < 42; i++) {
    const day = new Date(start);
    day.setDate(start.getDate() + i);

    const dayEvents = events.filter(e =>
      eventOccursOnDay(e, day)
    );

    const classes = [
      "day",
      day.getMonth() !== month ? "outside" : "",
      sameDay(day, today) ? "today" : ""
    ].filter(Boolean).join(" ");

    html.push(`
      <div class="${classes}">
        <div class="day-number">${day.getDate()}</div>

        ${dayEvents.slice(0, 3).map(event => {
          const index = events.indexOf(event);
          return eventChip(event, index);
        }).join("")}

        ${dayEvents.length > 3
          ? `<div class="more">+ ${dayEvents.length - 3} weitere</div>`
          : ""}
      </div>
    `);
  }

  $("calendar-grid").innerHTML = html.join("");
}

/* =========================================
   SPIEL-DETAILKARTE
   ========================================= */

function ensureEventModal() {
  if ($("event-modal")) return;

  const modal = document.createElement("div");

  modal.id = "event-modal";
  modal.className = "event-modal";
  modal.hidden = true;

  modal.innerHTML = `
    <div
      class="event-modal-backdrop"
      data-modal-close="true"
    ></div>

    <section
      class="event-modal-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-modal-title"
    >
      <button
        type="button"
        class="event-modal-close"
        aria-label="Detailansicht schließen"
        data-modal-close="true"
      >
        ×
      </button>

      <div id="event-modal-content"></div>
    </section>
  `;

  document.body.appendChild(modal);

  modal.addEventListener("click", event => {
    if (event.target.dataset.modalClose === "true") {
      closeEventDetails();
    }
  });
}

function openEventDetails(event, trigger) {
  if (!event) return;

  ensureEventModal();

  const modal = $("event-modal");
  const content = $("event-modal-content");

  const start = getEventStart(event);
  const isMatch = isMyTischtennisEvent(event);
  const home = isMatch && isHome(event);

  const dateText = event.allDay
    ? `Ganztägig · ${eventDateLabel(event)}`
    : `${fmtDate.format(start)} · ${getEventTimeLabel(event)}`;

  const location = event.location
    ? `
      <div class="event-modal-info">
        <span class="event-modal-icon">📍</span>
        <div>
          <span class="event-modal-label">Spielort</span>
          <strong>${escapeHTML(event.location)}</strong>
        </div>
      </div>
    `
    : "";

  const mapsLink = isMatch && !home && !isPast(event)
    ? renderMapsLink(event.location)
    : "";

  const badge = isMatch
    ? `
      <span class="match-badge">
        ${home ? "HEIMSPIEL" : "AUSWÄRTSSPIEL"}
      </span>
    `
    : "";

  const resultInfo =
    isMatch && isPast(event) && event.result
      ? `
        <div class="event-modal-info">
          <span class="event-modal-icon">${isWin(event) ? "🏆" : "🏓"}</span>
          <div>
            <span class="event-modal-label">Endergebnis</span>
            <strong style="font-size:22px;color:#166534;">
              ${escapeHTML(event.result)}
            </strong>
          </div>
        </div>
      `
      : "";

  content.innerHTML = `
    <div
      class="event-modal-color"
      style="--event-color:${escapeHTML(event.color || "#94a3b8")}"
    ></div>

    <div class="event-modal-body">

      <div class="event-modal-team">
        ${escapeHTML(event.source || getFeedName(event.sourceId))}
      </div>

      <div class="event-modal-badge">
        ${badge}
      </div>

      <h2 id="event-modal-title">
        ${escapeHTML(event.title)}
      </h2>

      <div class="event-modal-info">
        <span class="event-modal-icon">🗓️</span>
        <div>
          <span class="event-modal-label">Datum und Uhrzeit</span>
          <strong>${escapeHTML(dateText)}</strong>
        </div>
      </div>

      ${resultInfo}

      ${location}

      ${mapsLink ? `
        <div class="event-modal-actions">
          ${mapsLink}
        </div>
      ` : ""}

    </div>
  `;

  modal.hidden = false;
  document.body.classList.add("modal-open");

  modal.dataset.previousFocus = trigger
    ? "calendar-event"
    : "";

  modal.querySelector(".event-modal-close").focus();
}

function closeEventDetails() {
  const modal = $("event-modal");

  if (!modal || modal.hidden) return;

  modal.hidden = true;
  document.body.classList.remove("modal-open");

  const previousEvent = document.querySelector(
    ".event[data-event-index]"
  );

  if (previousEvent) {
    previousEvent.focus();
  }
}

/* Klick auf ein Spiel im Monatskalender */

$("calendar-grid").addEventListener("click", event => {
  const button = event.target.closest("[data-event-index]");

  if (!button) return;

  const selectedEvent = calendarEventLookup.get(
    button.dataset.eventIndex
  );

  if (selectedEvent) {
    openEventDetails(selectedEvent, button);
  }
});

/* Schließen mit Escape */

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeEventDetails();
  }
});

/* =========================================
   MONATSNAVIGATION
   ========================================= */

$("prev").addEventListener("click", () => {
  state.date = new Date(
    state.date.getFullYear(),
    state.date.getMonth() - 1,
    1
  );

  renderMonth();
});

$("next").addEventListener("click", () => {
  state.date = new Date(
    state.date.getFullYear(),
    state.date.getMonth() + 1,
    1
  );

  renderMonth();
});

$("today").addEventListener("click", () => {
  const d = new Date();

  state.date = new Date(d.getFullYear(), d.getMonth(), 1);

  renderMonth();
});

/* =========================================
   ALLE TERMINE ANZEIGEN
   ========================================= */

$("week-all").addEventListener("click", () => {
  state.selected = new Set(
    state.feeds
      .filter(f => isMyTischtennisEvent({ sourceId: f.id }))
      .map(f => f.id)
  );

  state.homeOnly = false;
  state.appointmentFilter = "upcoming";

  renderFilters();
  renderAppointmentFilter();
  setPage("appointments");
});

/* =========================================
   AKTUALISIEREN
   ========================================= */

async function load() {
  if (state.loading) return;

  state.loading = true;

  $("updated").textContent = "Kalenderdaten werden geladen …";
  $("refresh").disabled = true;

  try {
    const response = await fetch("/api/events", {
      cache: "no-store"
    });

    if (!response.ok) {
      throw new Error(`Serverfehler ${response.status}`);
    }

    const data = await response.json();

    state.events = Array.isArray(data.events)
      ? data.events
      : [];

    state.feeds = Array.isArray(data.feeds)
      ? data.feeds
      : [];

    const validIds = new Set(state.feeds.map(feed => feed.id));

    state.selected = new Set(
      [...state.selected].filter(id => validIds.has(id))
    );

    if (!state.selected.size) {
      state.feeds.forEach(feed => {
        state.selected.add(feed.id);
      });
    }

    renderFilters();
    renderAppointmentFilter();
    render();

    $("updated").textContent = data.updatedAt
      ? `Aktualisiert: ${new Intl.DateTimeFormat("de-DE", {
          dateStyle: "short",
          timeStyle: "short"
        }).format(new Date(data.updatedAt))}`
      : "Kalenderdaten aktualisiert";

    renderErrorDetails();

  } catch (error) {
    showError(`Kalender konnten nicht geladen werden: ${error.message}`);
    $("updated").textContent = "Verbindung fehlgeschlagen";

  } finally {
    state.loading = false;
    $("refresh").disabled = false;
  }
}

/* =========================================
   FEHLERMELDUNGEN VERSTECKEN
   ========================================= */

function showError(message) {
  const errors = $("notice").textContent
    ? $("notice").textContent.split("\n")
    : [];

  errors.push(message);

  $("notice").textContent = [...new Set(errors)].join("\n");
  $("info-button").classList.add("has-error");
}

function renderErrorDetails() {
  const staleFeeds = state.feeds.filter(f => f.stale);

  const messages = staleFeeds.map(feed =>
    `${feed.name}: ${feed.error || "Unbekannter Fehler"}`
  );

  $("notice").textContent = messages.length
    ? `Einige Kalender konnten nicht aktualisiert werden:\n${messages.join("\n")}\nDie zuletzt gespeicherten Termine bleiben erhalten.`
    : "";

  $("info-button").classList.toggle(
    "has-error",
    messages.length > 0
  );
}

$("info-button").addEventListener("click", () => {
  const details = $("error-details");
  const button = $("info-button");

  const open = details.hidden;

  details.hidden = !open;

  button.setAttribute("aria-expanded", String(open));

  if (open && !$("notice").textContent.trim()) {
    $("notice").textContent =
      "Keine Fehlermeldungen vorhanden. Der Kalenderstatus ist unauffällig.";
  }
});

/* =========================================
   RENDER-STEUERUNG
   ========================================= */

function render() {
  const upcomingMatches = getUpcomingMyTischtennisEvents();

  $("event-count").textContent =
    `${upcomingMatches.length} kommende Spiele`;

  if (state.page === "overview") {
    renderOverview();
  }

  if (state.page === "appointments") {
    renderAppointments();
  }

  if (state.page === "calendar") {
    renderMonth();
  }

  renderErrorDetails();
}

/* =========================================
   AKTUALISIEREN
   ========================================= */

$("refresh").addEventListener("click", load);

/* =========================================
   INITIALISIERUNG
   ========================================= */

renderAppointmentFilter();
setPage("overview");
load();
