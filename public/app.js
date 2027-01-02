
/* =========================================
   BSC SURHEIM – SPIELPLAN & ÜBERBLICK
   ========================================= */

/* Einstellungen auf diesem Gerät merken */
function readSetting(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeSetting(key, value) {
  try { localStorage.setItem(key, value); } catch { /* privater Modus */ }
}

const state = {
  events: [],
  feeds: [],
  selected: new Set(),
  date: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  page: "overview",
  homeOnly: false,
  appointmentFilter: "upcoming",
  loading: false,
  standings: {},
  standingsTeam: "herren1",
  standingsLoading: false,
  profileTeam: readSetting("team") || "herren1",
  profileRound: "rr",
  profileResults: 3,
  overviewResults: 3,
  profilePlayers: {},
  profilePlayersLoading: false,
  profilePlayersLoaded: false,
  profilePlayersError: null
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

function isWin(event) {
  const [home, away] = String(event.result || "").split(":").map(Number);
  return isHome(event) ? home > away : away > home;
}

/* Eigene Punkte gegen einen Tabellengegner (grün/rot/grau) */
function opponentScores(feedId, round, team) {
  const clean = name => String(name || "").toLowerCase().replace(/[\s_]+/g, " ").trim();
  const labels = { win: "Sieg", draw: "Unentschieden", loss: "Niederlage" };

  return state.events
    .filter(e =>
      e.sourceId === feedId &&
      /^\d+:\d+$/.test(e.result || "") &&
      !/Pok/i.test(e.title) &&
      inRound(e, feedId, round)
    )
    .sort((a, b) => getEventStart(a) - getEventStart(b))
    .map(e => {
      const sides = e.title.replace(/\s\([^()]*\)$/, "").split(" vs ");
      if (clean(sides[isHome(e) ? 1 : 0]) !== clean(team)) return "";

      const own = e.result.split(":")[isHome(e) ? 0 : 1];
      const type = outcome(e);
      return `<span class="own-score ${type}" title="${labels[type]} ${e.result}">${own}</span>`;
    })
    .join("");
}

/* Ergebnis als Link zum Spielbericht */
/* Kalender-Knopf zu einem kommenden Termin */
function eventActions(e) {
  const save = isPast(e)
    ? ""
    : `<a class="event-action" href="/api/ics?id=${encodeURIComponent(e.id)}" target="_blank" rel="noopener">📅 In Kalender</a>`;

  return save;
}

function reportLink(event, html) {
  if (!/^https:\/\//.test(event.reportUrl || "")) return html;

  return `<a class="report-link" href="${escapeHTML(event.reportUrl)}" target="_blank" rel="noopener noreferrer" title="Spielbericht öffnen">${html} ↗</a>`;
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
        ${reportLink(event, escapeHTML(event.result))}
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

/* Umschalter Kalender <-> Liste, oben rechts */
function updateViewToggle() {
  let button = $("view-toggle");

  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.id = "view-toggle";
    button.addEventListener("click", () => {
      setPage(state.page === "calendar" ? "appointments" : "calendar");
    });
  }

  const isCalendar = state.page === "calendar";
  button.hidden = !isCalendar && state.page !== "appointments";
  button.textContent = isCalendar ? "☷ Liste" : "▣ Kalender";

  const page = $(isCalendar ? "calendar-page" : "appointments-page");
  if (!button.hidden) page.prepend(button);
}

function setPage(page) {
  state.page = page;

  $("overview-page").hidden = page !== "overview";
  $("appointments-page").hidden = page !== "appointments";
  $("calendar-page").hidden = page !== "calendar";
  $("teams-page").hidden = page !== "teams";
  $("statistics-page").hidden = page !== "statistics";

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === (page === "appointments" ? "calendar" : page)
    );
  });

  const titles = {
    overview: "Überblick",
    appointments: "Kalender",
    calendar: "Kalender",
    teams: "Mannschaften",
    statistics: "Statistiken"
  };

  $("page-title").textContent = titles[page];

  updateViewToggle();
  render();

  if (page === "statistics") renderStatistics();

  if (page === "teams") {
    if (!Object.keys(state.standings).length) loadStandings();
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    /* "Kalender" öffnet standardmäßig die Listenansicht */
    setPage(button.dataset.page === "calendar" ? "appointments" : button.dataset.page);
  });
});

/* =========================================
   BILANZ UND BESTE MANNSCHAFT
   ========================================= */

/* Jugend: Vor- und Rückrunde getrennt */
function isYouth(id) {
  return String(id).startsWith("jugend");
}

function roundOf(event) {
  return getEventStart(event).getMonth() >= 7 ? "vr" : "rr";
}

function inRound(event, id, round) {
  return !isYouth(id) || round === "all" || roundOf(event) === round;
}

function getTeamStats(feedId, round = "all") {
  const stats = { wins: 0, draws: 0, losses: 0 };

  state.events.forEach(event => {
    if (
      event.sourceId !== feedId ||
      !event.result ||
      !inRound(event, feedId, round) ||
      /Pok/i.test(event.title)
    ) {
      return;
    }

    const [home, away] = event.result.split(":").map(Number);

    if (home === away) stats.draws++;
    else if (isWin(event)) stats.wins++;
    else stats.losses++;
  });

  stats.games = stats.wins + stats.draws + stats.losses;
  stats.rate = stats.games
    ? (2 * stats.wins + stats.draws) / (2 * stats.games)
    : 0;

  return stats;
}

function formatStats(stats) {
  return `${stats.wins} S · ${stats.draws} U · ${stats.losses} N`;
}

function outcome(event) {
  const [home, away] = event.result.split(":").map(Number);
  if (home === away) return "draw";
  return isWin(event) ? "win" : "loss";
}

function renderForm(feedId) {
  const names = { win: "Sieg", draw: "Unentschieden", loss: "Niederlage" };

  return getPastMyTischtennisEvents()
    .filter(e => e.sourceId === feedId && e.result)
    .slice(0, 5)
    .reverse()
    .map(e => {
      const o = outcome(e);
      return `<i class="form-dot ${o}" title="${names[o]} ${escapeHTML(e.result)}"></i>`;
    })
    .join("");
}

/* =========================================
   LETZTE ERGEBNISSE
   ========================================= */

function renderLastResults() {
  let section = $("last-results");

  if (!section) {
    section = document.createElement("section");
    section.id = "last-results";
    section.className = "overview-section";

    // Ergebnisbereich direkt nach der Wochenübersicht einfügen.
    const weekSection = $("week-events").closest(".overview-section");

    if (weekSection) {
      weekSection.after(section);
    } else {
      $("overview-page").append(section);
    }
  }

  const events = getPastMyTischtennisEvents()
    .filter(e => e.result && /^\d+\s*:\s*\d+$/.test(String(e.result).trim()));

  const outcomeLabels = {
    win: "Sieg",
    draw: "Unentschieden",
    loss: "Niederlage"
  };

  section.hidden = !events.length;
  section.innerHTML = `
    <div class="section-heading">
      <div>
        <h2>Letzte Ergebnisse</h2>
        <p class="results-subtitle">Die zuletzt gespielten Begegnungen</p>
      </div>
    </div>
    <div class="overview-events results-list">
      ${events.slice(0, state.overviewResults).map(e => {
        const resultType = outcome(e);
        const homeAway = isHome(e) ? "Heimspiel" : "Auswärtsspiel";
        return `
          <article class="result-row result-card result-${resultType}">
            <span class="result-status" aria-label="${outcomeLabels[resultType]}">
              <i class="form-dot ${resultType}"></i>
              <span>${outcomeLabels[resultType]}</span>
            </span>
            <div class="result-main">
              <div class="result-meta">
                <span class="result-team">${escapeHTML(e.source || getFeedName(e.sourceId))}</span>
                <span class="result-separator">·</span>
                <span>${fmtShortDate.format(getEventStart(e))}</span>
                <span class="result-homeaway">${homeAway}</span>
              </div>
              <div class="result-opponent">${escapeHTML(e.title)}</div>
                          </div>
            <strong class="result-score">${reportLink(e, escapeHTML(e.result))}</strong>
          </article>
        `;
      }).join("")}
    </div>
    ${events.length > state.overviewResults ? `<button type="button" class="more-results" data-more-overview>Weitere Ergebnisse ▾</button>` : ""}
  `;

  section.querySelector("[data-more-overview]")?.addEventListener("click", () => {
    state.overviewResults += 3;
    renderLastResults();
  });
}

function getCountdown(date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  const days = Math.round((day - startOfToday()) / 86400000);

  if (days === 0) return "HEUTE";
  if (days === 1) return "MORGEN";
  return `IN ${days} TAGEN`;
}

/* =========================================
   MANNSCHAFTSÜBERSICHT
   ========================================= */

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

          <span class="match-badge countdown">${getCountdown(start)}</span>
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

        <div class="event-card-actions">
          ${eventActions(event)}
        </div>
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
      <article class="week-event" role="button" tabindex="0" data-event-id="${escapeHTML(e.id)}">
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

  // Reihenfolge: Wochenübersicht → letzte Ergebnisse
  renderLastResults();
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

        <div class="event-card-actions">
          ${mapsLink}
          ${eventActions(e)}
        </div>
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
              ${reportLink(event, escapeHTML(event.result))}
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

      <div class="event-modal-actions">
        ${mapsLink}
        ${eventActions(event)}
      </div>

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
   BEDIENUNG: DUNKELMODUS, WISCHEN, ANTIPPEN
   ========================================= */

function showTheme() {
  const dark = document.documentElement.dataset.theme === "dark";
  $("theme-toggle").textContent = dark ? "☀" : "☾";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0b1120" : "#ffffff";
}

$("theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  writeSetting("theme", next);
  showTheme();
});
showTheme();

/* Im Monatskalender wischen = Monat wechseln */
let swipeStart = null;
$("calendar-grid").addEventListener("touchstart", event => {
  swipeStart = event.touches[0];
}, { passive: true });
$("calendar-grid").addEventListener("touchend", event => {
  if (!swipeStart) return;
  const x = event.changedTouches[0].clientX - swipeStart.clientX;
  const y = event.changedTouches[0].clientY - swipeStart.clientY;
  swipeStart = null;
  if (Math.abs(x) > 60 && Math.abs(x) > Math.abs(y) * 1.5) {
    $(x < 0 ? "next" : "prev").click();
  }
}, { passive: true });

/* "Diese Woche": Antippen öffnet die Details */
function openWeekEvent(target) {
  const card = target.closest("[data-event-id]");
  const found = card && state.events.find(e => String(e.id) === card.dataset.eventId);
  if (found) openEventDetails(found);
}
$("week-events").addEventListener("click", event => openWeekEvent(event.target));
$("week-events").addEventListener("keydown", event => {
  if (event.key === "Enter") openWeekEvent(event.target);
});

/* Beim Zurückkehren zur Seite neue Daten holen */
let hiddenSince = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenSince = Date.now();
  else if (hiddenSince && Date.now() - hiddenSince > 15 * 60 * 1000) load();
});

/* =========================================
   STATISTIK
   ========================================= */

const STAT_GROUPS = {
  herren: { label: "Erwachsene", ids: ["herren1", "herren2", "herren3"], minSingle: 4, minDouble: 2 },
  jugend: { label: "Jugend", ids: ["jugend1", "jugend2"], minSingle: 4, minDouble: 2 }
};
let statGroup = "herren";

/* Bilanzen je Name addieren (Jugend: Vor- und Rückrunde zusammen) */
function sumBalances(entries) {
  const map = new Map();

  entries.forEach(entry => {
    const match = String(entry.balance || "").match(/^(\d+):(\d+)$/);
    if (!match || !entry.name) return;

    const item = map.get(entry.name) || { name: entry.name, wins: 0, losses: 0 };
    item.wins += Number(match[1]);
    item.losses += Number(match[2]);
    map.set(entry.name, item);
  });

  return [...map.values()]
    .map(item => ({ ...item, games: item.wins + item.losses }))
    .filter(item => item.games);
}

/* Beste zuerst: Siegquote, dann Anzahl Siege */
function rankByQuote(list, minGames) {
  const enough = list.filter(item => item.games >= minGames);
  return (enough.length ? enough : list)
    .filter(item => item.wins)
    .sort((a, b) => b.wins / b.games - a.wins / a.games || b.wins - a.wins)
    .slice(0, 3);
}

function statPanel(title, hint, rows) {
  return `<section class="profile-panel">
    <div class="profile-panel-heading"><h3>${title}</h3><span>${hint}</span></div>
    ${rows.length
      ? rows.map(([rank, name, value]) => `<div class="bilanz-row"><span>${rank}</span><span>${escapeHTML(name)}</span><strong>${escapeHTML(value)}</strong></div>`).join("")
      : `<p class="profile-muted">Noch keine Daten vorhanden.</p>`}
  </section>`;
}

function teamHighlights(ids) {
  const games = state.events
    .filter(e => ids.includes(e.sourceId) && /^\d+:\d+$/.test(e.result || "") && !/Pok/i.test(e.title))
    .sort((a, b) => getEventStart(a) - getEventStart(b));

  if (!games.length) return [];

  const name = e => getFeedName(e.sourceId);
  const quote = list => list.length
    ? `${Math.round(list.filter(e => outcome(e) === "win").length / list.length * 100)} % von ${list.length}`
    : "–";
  const margin = e => {
    const [home, away] = e.result.split(":").map(Number);
    return Math.abs(home - away);
  };

  const rows = [
    ["🏠", "Siege daheim", quote(games.filter(e => isHome(e)))],
    ["🚌", "Siege auswärts", quote(games.filter(e => !isHome(e)))]
  ];

  const biggest = games.filter(e => outcome(e) === "win").sort((a, b) => margin(b) - margin(a))[0];
  if (biggest) rows.push(["💥", `Höchster Sieg (${name(biggest)})`, biggest.result]);

  const streaks = ids.map(id => {
    let run = 0;
    let best = 0;
    games.filter(e => e.sourceId === id).forEach(e => {
      run = outcome(e) === "win" ? run + 1 : 0;
      best = Math.max(best, run);
    });
    return { id, best };
  }).sort((a, b) => b.best - a.best)[0];

  if (streaks.best > 1) {
    rows.push(["🔥", `Längste Siegesserie (${getFeedName(streaks.id)})`, `${streaks.best} Spiele`]);
  }

  return rows;
}

/* Einfache Sichtsperre (kein echter Schutz, der Code ist öffentlich) */
const STAT_PASSWORD = "1989";
let statUnlocked = readSetting("statUnlocked") === STAT_PASSWORD;

function renderStatisticsLock(container) {
  container.innerHTML = `
    <form class="profile-panel stat-lock" id="stat-lock">
      <h3>🔒 Statistik</h3>
      <p class="profile-muted">Bitte Passwort eingeben.</p>
      <input id="stat-password" type="password" inputmode="numeric" autocomplete="current-password" aria-label="Passwort" required>
      <button type="submit" class="appointment-filter-button active">Öffnen</button>
      <p class="stat-lock-error" role="alert" hidden>Falsches Passwort.</p>
    </form>`;
}

$("statistics-content").addEventListener("submit", event => {
  event.preventDefault();
  if ($("stat-password").value.trim() !== STAT_PASSWORD) {
    event.target.querySelector(".stat-lock-error").hidden = false;
    $("stat-password").value = "";
    return;
  }
  statUnlocked = true;
  writeSetting("statUnlocked", STAT_PASSWORD);
  renderStatistics();
});

function renderStatistics() {
  const container = $("statistics-content");

  if (!statUnlocked) {
    // Laufende Eingabe nicht überschreiben
    if (!$("stat-lock")) renderStatisticsLock(container);
    return;
  }

  if (!state.profilePlayersLoaded) {
    loadProfilePlayers();
    container.innerHTML = `<p class="profile-muted">Statistik wird geladen …</p>`;
    return;
  }

  const group = STAT_GROUPS[statGroup];
  const sheets = group.ids
    .flatMap(id => [state.profilePlayers[id], state.profilePlayers[`${id}-rr`]])
    .filter(Boolean);

  const singles = sumBalances(sheets.flatMap(sheet => sheet.allPlayers || sheet.players || []));
  const doubles = sumBalances(sheets.flatMap(sheet => (sheet.doubles || []).map(double => ({
    name: double.names.split(" / ").sort().join(" / "),
    balance: double.balance
  }))));

  const medals = ["🥇", "🥈", "🥉"];
  const ranked = list => list.map((item, i) => [
    medals[i],
    item.name,
    `${item.wins}:${item.losses} · ${Math.round(item.wins / item.games * 100)} %`
  ]);

  container.innerHTML =
    `<div class="appointment-filter">${Object.entries(STAT_GROUPS).map(([key, value]) =>
      `<button type="button" class="appointment-filter-button ${key === statGroup ? "active" : ""}" data-stat-group="${key}">${value.label}</button>`).join("")}</div>` +
    statPanel("Beste Einzelspieler", `ab ${group.minSingle} Spielen`, ranked(rankByQuote(singles, group.minSingle))) +
    statPanel("Beste Doppel", `ab ${group.minDouble} Spielen`, ranked(rankByQuote(doubles, group.minDouble))) +
    statPanel("Dauerbrenner", "meiste Einzel", [...singles]
      .sort((a, b) => b.games - a.games)
      .slice(0, 3)
      .map((item, i) => [medals[i], item.name, `${item.games} Einzel`])) +
    statPanel("Mannschaften", "Saison 2026/27", teamHighlights(group.ids));
}

$("statistics-content").addEventListener("click", event => {
  const button = event.target.closest("[data-stat-group]");
  if (!button) return;
  statGroup = button.dataset.statGroup;
  renderStatistics();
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

/* Stand der Spieldaten (ältester erfolgreicher Abruf der Mannschaften) */
function showDataStand(data) {
  const times = (data.feeds || [])
    .filter(feed => feed.provider === "mytischtennis" && feed.lastSuccessAt)
    .map(feed => new Date(feed.lastSuccessAt).getTime());
  const time = times.length ? Math.min(...times) : Date.parse(data.updatedAt);

  const until = data.resultsUntil
    ? new Intl.DateTimeFormat("de-DE", {
        day: "2-digit", month: "2-digit", year: "numeric",
        timeZone: "Europe/Berlin"
      }).format(new Date(data.resultsUntil))
    : null;

  const label = until
    ? `Ergebnisse bis ${until}`
    : Number.isNaN(time)
    ? ""
    : `Stand: ${new Intl.DateTimeFormat("de-DE", {
        day: "2-digit", month: "2-digit",
        hour: "2-digit", minute: "2-digit",
        timeZone: "Europe/Berlin"
      }).format(time)} Uhr`;

  $("data-stand").textContent = label;
  $("updated").textContent = label || "Kalenderdaten aktualisiert";
}

async function load() {
  if (state.loading) return;

  state.loading = true;

  $("updated").textContent = "Kalenderdaten werden geladen …";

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

    showDataStand(data);

    renderErrorDetails();

  } catch (error) {
    showError(`Kalender konnten nicht geladen werden: ${error.message}`);
    $("updated").textContent = "Verbindung fehlgeschlagen";

  } finally {
    state.loading = false;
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
   MANNSCHAFTSPROFILE
   ========================================= */

const PROFILE_STANDING_IDS = {
  herren1: "herren1", herren2: "herren2", herren3: "herren3",
  jugend1: "jugend1", jugend2: "jugend2"
};

function getProfileFeed(id) {
  return state.feeds.find(feed => feed.id === id) || {
    id,
    name: ({herren1:"Herren 1",herren2:"Herren 2",herren3:"Herren 3",jugend1:"Jugend 1",jugend2:"Jugend 2"})[id] || id,
    color: "#315b91"
  };
}

// Quellen der automatisch geladenen Spielerbilanzen (nur Herren 1 + Herren 2).
const PROFILE_PLAYER_SOURCES = {
  herren1: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Erwachsene_Bezirksklasse_B_Gruppe_8_%28Bayerischer_TTV_-_Oberbayern-Ost%29/gruppe/523893/mannschaft/3114154/BSC_Surheim/spielerbilanzen/gesamt",
  herren2: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Erwachsene_Bezirksklasse_D_Gruppe_8_%28Bayerischer_TTV_-_Oberbayern-Ost%29/gruppe/524212/mannschaft/3117444/BSC_Surheim_II/spielerbilanzen/gesamt",
  herren3: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Erwachsene_Bezirksklasse_E_Gruppe_2_%28Bayerischer_TTV_-_Oberbayern-Ost%29/gruppe/529837/mannschaft/3149543/BSC_Surheim_III/spielerbilanzen/gesamt",
  jugend1: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Jugend_19_Bezirksklasse_A_Gruppe_2_%28Bayerischer_TTV_-_Oberbayern-Ost%29_Vorrunde/gruppe/524312/mannschaft/3119831/BSC_Surheim/spielerbilanzen/gesamt",
  jugend2: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Jugend_19_Bezirksklasse_B_Gruppe_3_%28Bayerischer_TTV_-_Oberbayern-Ost%29_Vorrunde/gruppe/524481/mannschaft/3163485/BSC_Surheim_II/spielerbilanzen/gesamt"
};

async function loadProfilePlayers(force = false) {
  if (state.profilePlayersLoading || (state.profilePlayersLoaded && !force)) return;
  state.profilePlayersLoading = true;
  state.profilePlayersError = null;
  try {
    const response = await fetch(`/api/player-balances`, {
      headers: { "accept": "application/json" },
      cache: "no-store"
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    state.profilePlayers = payload.teams || {};
    state.profilePlayersLoaded = true;
  } catch (error) {
    console.warn("Spielerbilanzen konnten nicht geladen werden:", error);
    state.profilePlayersError = error.message || "Unbekannter Fehler";
    state.profilePlayersLoaded = true;
  } finally {
    state.profilePlayersLoading = false;
    if (state.page === "teams") renderTeamProfiles();
    if (state.page === "statistics") renderStatistics();
  }
}

function renderTeamProfiles() {
  const list = $("team-profile-list");
  const detail = $("team-profile-detail");
  if (!list || !detail) return;

  const ids = ["herren1", "herren2", "herren3", "jugend1", "jugend2"];
  if (!state.profilePlayersLoaded && !state.profilePlayersLoading) loadProfilePlayers();
  const available = ids.filter(id => state.feeds.some(feed => feed.id === id) || state.events.some(event => event.sourceId === id));
  const teamIds = available.length ? available : ids;

  list.innerHTML = teamIds.map(id => {
    const feed = getProfileFeed(id);
    const stats = getTeamStats(id);
    return `<button class="profile-team-chip ${state.profileTeam === id ? "active" : ""}" data-profile-team="${escapeHTML(id)}">
      <span class="profile-team-dot" style="--team-color:${escapeHTML(feed.color || "#315b91")}"></span>
      <span>${escapeHTML(feed.name)}</span>
      <small>${stats.games} Spiele</small>
    </button>`;
  }).join("");

  list.querySelectorAll("[data-profile-team]").forEach(button => button.addEventListener("click", () => {
    state.profileTeam = button.dataset.profileTeam;
    writeSetting("team", state.profileTeam);
    state.profileResults = 3;
    renderTeamProfiles();
  }));

  const id = state.profileTeam;
  const feed = getProfileFeed(id);
  const round = state.profileRound;
  const dataKey = isYouth(id) && round === "rr" ? `${id}-rr` : id;
  const stats = getTeamStats(id, round);
  const all = state.events.filter(event => event.sourceId === id && isMyTischtennisEvent(event) && inRound(event, id, round));
  const past = sortEvents(all.filter(event => getEventStart(event) && getEventStart(event) < startOfToday() && event.result), true);
  const upcoming = sortEvents(all.filter(event => getEventStart(event) && getEventStart(event) >= startOfToday())).slice(0, 3);
  const roundSwitch = isYouth(id)
    ? `<div class="appointment-filter">${[["vr", "Vorrunde"], ["rr", "Rückrunde"]].map(([key, label]) => `<button type="button" class="appointment-filter-button ${round === key ? "active" : ""}" data-round="${key}">${label}</button>`).join("")}</div>`
    : "";
  const standing = state.standings[dataKey];
  const standingsRows = Array.isArray(standing?.rows) ? standing.rows : [];
  const standingsTable = standingsRows.length ? `<div class="standings-table-wrap profile-standings-table-wrap"><table class="standings-table profile-standings-table"><thead><tr><th>Pl.</th><th>Mannschaft</th><th>Sp.</th><th>S</th><th>U</th><th>N</th><th>Punkte</th></tr></thead><tbody>${standingsRows.map(row => `<tr class="${row.isBSC ? "bsc-row" : ""}"><td class="rank">${escapeStanding(row.rank)}</td><td class="club-name">${escapeStanding(row.team)}${row.isBSC ? "" : opponentScores(id, round, row.team)}</td><td>${escapeStanding(row.played)}</td><td>${escapeStanding(row.wins)}</td><td>${escapeStanding(row.draws)}</td><td>${escapeStanding(row.losses)}</td><td class="points">${escapeStanding(row.points)}</td></tr>`).join("")}</tbody></table></div><p class="score-legend"><span><i class="own-score win">8</i> Sieg</span><span><i class="own-score loss">3</i> Niederlage</span><span><i class="own-score draw">5</i> Unentschieden</span><small>Zahl = unsere Punkte gegen diesen Gegner</small></p>` : `<p class="profile-muted">${state.standingsLoading ? "Tabellendaten werden geladen …" : (standing?.error || state.standingsError || "Die vollständige Tabelle ist aktuell nicht verfügbar.")}</p>`;
  const rate = stats.games ? Math.round((stats.wins / stats.games) * 100) : 0;
  const playerData = state.profilePlayers[dataKey];
  const singles = playerData?.players || [];
  const doubles = playerData?.doubles || [];
  const bilanzRow = (rank, name, balance) => {
    const [wins, losses] = String(balance || "").split(":").map(Number);
    const games = wins + losses;
    const quote = games ? Math.round(wins / games * 100) : null;

    return `<div class="bilanz-card">
      <span class="bilanz-rank">${escapeHTML(rank)}</span>
      <span class="bilanz-name">${escapeHTML(name)}</span>
      ${quote === null
        ? `<span class="bilanz-score">${escapeHTML(balance || "–")}</span>`
        : `<span class="bilanz-score"><b class="won">${wins}</b>:<b class="lost">${losses}</b></span>
           <span class="bilanz-bar" title="${quote} % gewonnen"><i style="width:${quote}%"></i></span>
           <span class="bilanz-quote">${quote} %</span>`}
    </div>`;
  };
  const bilanzMarkup = singles.length
    ? `<h4 class="bilanz-title">Einzel</h4>
       ${singles.map(p => bilanzRow(p.rank, p.name, p.balance)).join("")}
       <h4 class="bilanz-title">Doppel</h4>
       ${doubles.length ? doubles.map((d, i) => bilanzRow(`${i + 1}.`, d.names, d.balance)).join("") : `<p class="profile-muted">Keine Doppelbilanzen verfügbar.</p>`}`
    : `<p class="profile-muted">${state.profilePlayersLoading ? "Bilanzen werden geladen …" : escapeHTML(playerData?.error || state.profilePlayersError || "Noch keine Bilanzen vorhanden.")}</p>`;
  const resultMarkup = (event) => {
    const type = outcome(event);
    const label = type === "win" ? "Sieg" : type === "draw" ? "Unentschieden" : "Niederlage";
    return `<article class="profile-match profile-result-${type}">
      <div class="profile-match-main"><strong>${escapeHTML(event.title || "Begegnung")}</strong><small>${getEventStart(event) ? fmtDate.format(getEventStart(event)) : ""} · ${isHome(event) ? "Heim" : "Auswärts"}</small></div>
      <span class="profile-match-score">${reportLink(event, escapeHTML(event.result))}</span><span class="profile-match-label">${label}</span>
    </article>`;
  };
  const upcomingMarkup = (event) => `<article class="profile-match profile-upcoming-match">
    <div class="profile-match-main"><strong>${escapeHTML(event.title || "Begegnung")}</strong><small>${getEventStart(event) ? fmtDate.format(getEventStart(event)) : ""} · ${isHome(event) ? "Heimspiel" : "Auswärtsspiel"}</small></div>
    <span class="profile-match-score profile-date-score">${getEventStart(event) ? fmtTime.format(getEventStart(event)) : ""}</span>
  </article>`;

  detail.innerHTML = `${roundSwitch}<section class="profile-hero">
      <div class="profile-hero-top"><span class="profile-team-dot large" style="--team-color:${escapeHTML(feed.color || "#315b91")}"></span><span class="profile-season">SAISON 2026/27</span></div>
      <h2>${escapeHTML(feed.name)}${isYouth(id) ? ` · ${round === "vr" ? "Vorrunde" : "Rückrunde"}` : ""}</h2>
      <p>Spielbilanz und Begegnungen der Mannschaft</p>
      <div class="profile-stat-grid">
        <div><strong>${stats.games}</strong><small>Spiele</small></div>
        <div><strong>${stats.wins}</strong><small>Siege</small></div>
        <div><strong>${stats.draws}</strong><small>Unentschieden</small></div>
        <div><strong>${stats.losses}</strong><small>Niederlagen</small></div>
      </div>
      <div class="profile-winbar"><span style="width:${rate}%"></span></div>
      <small class="profile-win-caption">${rate}% der Begegnungen gewonnen</small>
    </section>
    <div class="profile-two-col">
      <section class="profile-panel"><div class="profile-panel-heading"><h3>Bilanzen</h3></div>
        ${bilanzMarkup}
      </section>
      <section class="profile-panel profile-full-standings-panel"><div class="profile-panel-heading"><h3>Ligatabelle</h3><span>${standing?.updatedAt ? `Stand ${escapeHTML(new Intl.DateTimeFormat("de-DE", { dateStyle: "short" }).format(new Date(standing.updatedAt)))}` : "2026/27"}</span></div>
        ${standingsTable}
      </section>
    </div>
    <section class="profile-panel profile-matches-panel"><div class="profile-panel-heading"><h3>Letzte Ergebnisse</h3></div>
      ${past.length ? `<div class="profile-match-list">${past.slice(0, state.profileResults).map(resultMarkup).join("")}</div>${past.length > state.profileResults ? `<button type="button" class="more-results" data-more-results>Weitere Ergebnisse ▾</button>` : ""}` : `<p class="profile-muted">Für diese Mannschaft liegen noch keine abgeschlossenen Ergebnisse vor.</p>`}
    </section>
    <section class="profile-panel profile-matches-panel"><div class="profile-panel-heading"><h3>Kommende Spiele</h3><span>Max. 3 Spiele</span></div>
      ${upcoming.length ? `<div class="profile-match-list">${upcoming.map(upcomingMarkup).join("")}</div>` : `<p class="profile-muted">Aktuell sind keine kommenden Spiele eingetragen.</p>`}
    </section>`;


  detail.querySelector("[data-more-results]")?.addEventListener("click", () => {
    state.profileResults += 3;
    renderTeamProfiles();
  });

  detail.querySelectorAll("[data-round]").forEach(button => button.addEventListener("click", () => {
    state.profileRound = button.dataset.round;
    state.profileResults = 3;
    renderTeamProfiles();
  }));
}

/* =========================================
   LIGATABELLEN IN DEN TEAMPROFILEN
   ========================================= */

function escapeStanding(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[char]);
}

async function loadStandings(force = false) {
  if (state.standingsLoading) return;
  state.standingsLoading = true;
  if (state.page === "teams") renderTeamProfiles();
  try {
    const response = await fetch(`/api/standings`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Serverfehler ${response.status}`);
    const data = await response.json();
    state.standings = data.teams || {};
  } catch (error) {
    state.standingsError = error.message || "Tabellen konnten nicht geladen werden.";
  } finally {
    state.standingsLoading = false;
    if (state.page === "teams") renderTeamProfiles();
  }
}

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

  if (state.page === "teams") {
    renderTeamProfiles();
  }

  renderErrorDetails();
}

/* =========================================
   AKTUALISIEREN
   ========================================= */

/* Geöffnete Seite alle 2 Stunden neu laden */
setInterval(load, 2 * 60 * 60 * 1000);

/* =========================================
   INITIALISIERUNG
   ========================================= */

if (window.self !== window.top) {
  document.documentElement.classList.add("embed");
}

const modernStyles = document.createElement("link");
modernStyles.rel = "stylesheet";
modernStyles.href = "/modern.css?v=18";
document.head.appendChild(modernStyles);

renderAppointmentFilter();
setPage("overview");
load();

/* =========================================
   BSC SURHEIM – IFRAME HÖHENANPASSUNG
   ========================================= */

(function setupIframeHeight() {

  if (window.self === window.top) return;

  let lastHeight = 0;
  let scheduled = false;

  function updateIframeHeight() {

    if (scheduled) return;

    scheduled = true;

    requestAnimationFrame(() => {

      scheduled = false;

      const shell = document.querySelector(".shell");

      if (!shell) return;

      const height = Math.ceil(
        shell.getBoundingClientRect().height +
        90
      );

      if (height <= 0 || height === lastHeight) return;

      lastHeight = height;

      window.parent.postMessage({
        type: "bsc-calendar-height",
        height: height
      }, "*");

    });
  }

  const observer = new ResizeObserver(updateIframeHeight);

  observer.observe(document.body);
  observer.observe(document.querySelector(".shell"));

  const mutationObserver = new MutationObserver(updateIframeHeight);

  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden", "class", "style"]
  });

  window.addEventListener("resize", updateIframeHeight);
  window.addEventListener("load", updateIframeHeight);

  updateIframeHeight();

  setTimeout(updateIframeHeight, 500);
  setTimeout(updateIframeHeight, 1500);

})();
