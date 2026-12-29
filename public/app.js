
const state = {
  events: [],
  feeds: [],
  selected: new Set(),
  date: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  view: "month",
  homeOnly: false
};

const $ = (id) => document.getElementById(id);

const fmtMonth = new Intl.DateTimeFormat("de-DE", {
  month: "long",
  year: "numeric"
});

const fmtDate = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "2-digit",
  month: "long"
});

const fmtTime = new Intl.DateTimeFormat("de-DE", {
  hour: "2-digit",
  minute: "2-digit"
});

const fmtShortDate = new Intl.DateTimeFormat("de-DE", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric"
});

// =========================================
// DATUMSFUNKTIONEN
// =========================================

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

// =========================================
// GANZTÄGIGE UND MEHRTÄGIGE TERMINE
// =========================================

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

// =========================================
// HTML SICHER AUSGEBEN
// =========================================

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

// =========================================
// MYTISCHTENNIS ERKENNUNG
// =========================================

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

// =========================================
// GOOGLE MAPS
// =========================================

function googleMapsUrl(location) {
  if (!location || !location.trim()) {
    return "";
  }

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.trim())}`;
}

function renderMapsLink(location) {
  if (!location || !location.trim()) {
    return "";
  }

  const url = googleMapsUrl(location);

  return `
    <a
      class="maps-link"
      href="${escapeHTML(url)}"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Veranstaltungsort in Google Maps öffnen"
    >
      <span class="maps-icon">↗</span>
      Route öffnen
    </a>
  `;
}

// =========================================
// HEIM- UND AUSWÄRTSSPIELE
// =========================================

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
    <span class="match-badge home-badge">
      ${label}
    </span>
  `;
}

// =========================================
// MANNSCHAFTEN GRUPPIEREN
// =========================================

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

function updateGroupFilters() {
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

  $("group-all").classList.toggle("active", allSelected);
  $("group-men").classList.toggle("active", menSelected);
  $("group-youth").classList.toggle("active", youthSelected);

  $("group-men").disabled = menFeeds.length === 0;
  $("group-youth").disabled = youthFeeds.length === 0;
}

// =========================================
// SICHTBARE TERMINE
// =========================================

function visibleEvents() {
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

  return state.events
    .filter(e => {
      const start = getEventStart(e);
      const end = getEventEnd(e);

      if (!start || Number.isNaN(start.getTime())) {
        return false;
      }

      const isSelectedTeam = state.selected.has(e.sourceId);
      const isHomeMatch =
        !state.homeOnly ||
        !isMyTischtennisEvent(e) ||
        isHome(e);

      const overlapsMonth = e.allDay
        ? start < monthEnd && end > monthStart
        : start >= monthStart && start < monthEnd;

      return isSelectedTeam && isHomeMatch && overlapsMonth;
    })
    .sort((a, b) => getEventStart(a) - getEventStart(b));
}

// =========================================
// MANNSCHAFTSFILTER
// =========================================

function renderFilters() {
  $("team-filters").innerHTML = state.feeds.map(feed => `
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

  $("team-filters").querySelectorAll("button").forEach(button => {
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

  $("legend").innerHTML = state.feeds
    .filter(f => state.selected.has(f.id))
    .map(f => `
      <span class="legend-item" style="--team:${escapeHTML(f.color)}">
        <i></i>
        ${escapeHTML(f.name)}
      </span>
    `).join("");

  updateGroupFilters();
}

// =========================================
// ANSICHTSSTEUERUNG
// =========================================

function updateViewVisibility() {
  const isMonth = state.view === "month";

  const calendarGrid = $("calendar-grid");
  const eventList = $("event-list");

  calendarGrid.hidden = !isMonth;
  eventList.hidden = isMonth;

  calendarGrid.style.setProperty(
    "display",
    isMonth ? "grid" : "none",
    "important"
  );

  eventList.style.setProperty(
    "display",
    isMonth ? "none" : "grid",
    "important"
  );
}

// =========================================
// MONATSNAVIGATION
// =========================================

function renderMonthShortcuts() {
  const months = [];

  for (let offset = -3; offset <= 3; offset++) {
    const d = new Date(
      state.date.getFullYear(),
      state.date.getMonth() + offset,
      1
    );

    months.push(`
      <button
        data-offset="${offset}"
        class="${offset === 0 ? "active" : ""}"
      >
        ${new Intl.DateTimeFormat("de-DE", {
          month: "short",
          year: "numeric"
        }).format(d)}
      </button>
    `);
  }

  $("month-shortcuts").innerHTML = months.join("");

  $("month-shortcuts").querySelectorAll("button").forEach(button => {
    button.addEventListener("click", () => {
      state.date = new Date(
        state.date.getFullYear(),
        state.date.getMonth() + Number(button.dataset.offset),
        1
      );

      render();
    });
  });
}

// =========================================
// TERMIN-KARTEN MONATSANSICHT
// =========================================

function eventChip(e) {
  const start = getEventStart(e);

  const time = e.allDay
    ? "Ganztägig"
    : start
      ? fmtTime.format(start)
      : "";

  const title = escapeHTML(e.title);

  return `
    <div
      class="event"
      title="${title}"
      style="--event-color:${escapeHTML(e.color)}"
    >
      ${title}
      <span class="event-time">${time}</span>
    </div>
  `;
}

// =========================================
// MONATSANSICHT
// =========================================

function renderMonth(events) {
  const year = state.date.getFullYear();
  const month = state.date.getMonth();

  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1);

  const mondayOffset = (first.getDay() + 6) % 7;
  start.setDate(1 - mondayOffset);

  const today = new Date();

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
        ${dayEvents.slice(0, 3).map(eventChip).join("")}
        ${dayEvents.length > 3
          ? `<div class="more">+ ${dayEvents.length - 3} weitere</div>`
          : ""}
      </div>
    `);
  }

  $("calendar-grid").innerHTML = html.join("");

  $("calendar-grid").style.removeProperty("display");
  $("calendar-grid").hidden = false;

  $("event-list").style.setProperty(
    "display",
    "none",
    "important"
  );

  $("event-list").hidden = true;
}

// =========================================
// LISTENANSICHT – TERMIN-KARTEN
// =========================================

function renderList(events) {
  if (!events.length) {
    $("event-list").innerHTML = `
      <div class="empty">
        <div class="empty-icon">📅</div>
        <strong>Keine Termine gefunden</strong>
        <span>Für diesen Monat sind aktuell keine Termine vorhanden.</span>
      </div>
    `;
  } else {
    let last = "";

    $("event-list").innerHTML = events.map(e => {
      const d = getEventStart(e);
      const key = dateKey(d);

      const heading = key !== last
        ? `<div class="list-day">${fmtDate.format(d)}</div>`
        : "";

      last = key;

      const dateText = e.allDay
        ? `Ganztägig · ${eventDateLabel(e)}`
        : fmtTime.format(d);

      const isMyTischtennis = isMyTischtennisEvent(e);
      const home = isMyTischtennis && isHome(e);

      const location = e.location
        ? `
          <div class="event-location">
            <span class="location-icon">📍</span>
            <span>${escapeHTML(e.location)}</span>
          </div>
        `
        : "";

      // Maps ausschließlich bei MyTischtennis-Auswärtsspielen
      const mapsLink = isMyTischtennis && !home
        ? renderMapsLink(e.location)
        : "";

      const matchBadge = getMatchBadge(e);

      return `
        ${heading}

        <article
          class="list-event modern-event-card"
          style="--event-color:${escapeHTML(e.color)}"
        >
          <div class="event-color-bar"></div>

          <div class="details">

            <div class="event-card-top">
              <div class="event-team">
                ${escapeHTML(e.source || "BSC Surheim")}
              </div>

              ${matchBadge}
            </div>

            <strong class="event-title">
              ${escapeHTML(e.title)}
            </strong>

            <div class="event-meta">
              <span class="event-date">
                <span>◷</span>
                ${escapeHTML(dateText)}
              </span>
            </div>

            ${location}

            ${mapsLink ? `
              <div class="event-card-actions">
                ${mapsLink}
              </div>
            ` : ""}

          </div>
        </article>
      `;
    }).join("");
  }

  $("calendar-grid").style.setProperty(
    "display",
    "none",
    "important"
  );

  $("calendar-grid").hidden = true;

  $("event-list").style.removeProperty("display");
  $("event-list").hidden = false;
}

// =========================================
// KALENDER RENDERN
// =========================================

function render() {
  $("month-label").textContent = fmtMonth.format(state.date);

  renderMonthShortcuts();

  const events = visibleEvents();

  $("event-count").textContent =
    `${events.length} Begegnungen und Termine`;

  if (state.view === "month") {
    renderMonth(events);
  } else {
    renderList(events);
  }

  $("month-view").classList.toggle(
    "active",
    state.view === "month"
  );

  $("list-view").classList.toggle(
    "active",
    state.view === "list"
  );

  $("home-only").classList.toggle(
    "active",
    state.homeOnly
  );

  $("home-only").textContent = state.homeOnly
    ? "Alle Spiele anzeigen"
    : "Nur Heimspiele";

  const staleFeeds = state.feeds.filter(f => f.stale);

  $("notice").hidden = !staleFeeds.length;

  $("notice").textContent = staleFeeds.length
    ? `Einige Kalender konnten nicht aktualisiert werden:\n${staleFeeds.map(f => `${f.name}: ${f.error || "Unbekannter Fehler"}`).join("\n")}\nDie zuletzt gespeicherten Termine bleiben erhalten.`
    : "";
}

// =========================================
// KALENDERDATEN LADEN
// =========================================

async function load() {
  $("updated").textContent = "Kalenderdaten werden geladen …";

  $("refresh").disabled = true;

  try {
    const response = await fetch("/api/events");

    if (!response.ok) {
      throw new Error(`Serverfehler ${response.status}`);
    }

    const data = await response.json();

    state.events = data.events || [];
    state.feeds = data.feeds || [];

    const validIds = new Set(state.feeds.map(feed => feed.id));

    state.selected = new Set(
      [...state.selected].filter(id => validIds.has(id))
    );

    if (!state.selected.size) {
      state.feeds.forEach(feed => state.selected.add(feed.id));
    }

    renderFilters();
    render();

    $("updated").textContent =
      `Zuletzt aktualisiert: ${
        new Intl.DateTimeFormat("de-DE", {
          dateStyle: "short",
          timeStyle: "short"
        }).format(new Date(data.updatedAt))
      }`;

  } catch (error) {
    $("notice").hidden = false;

    $("notice").textContent =
      `Kalender konnten nicht geladen werden: ${error.message}`;

    $("updated").textContent = "Verbindung fehlgeschlagen";

  } finally {
    $("refresh").disabled = false;
  }
}

// =========================================
// GRUPPENFILTER
// =========================================

$("group-all").addEventListener("click", () => {
  setGroupSelection("all");
});

$("group-men").addEventListener("click", () => {
  setGroupSelection("men");
});

$("group-youth").addEventListener("click", () => {
  setGroupSelection("youth");
});

// =========================================
// MONATSNAVIGATION
// =========================================

$("prev").addEventListener("click", () => {
  state.date = new Date(
    state.date.getFullYear(),
    state.date.getMonth() - 1,
    1
  );

  render();
});

$("next").addEventListener("click", () => {
  state.date = new Date(
    state.date.getFullYear(),
    state.date.getMonth() + 1,
    1
  );

  render();
});

$("today").addEventListener("click", () => {
  const d = new Date();

  state.date = new Date(
    d.getFullYear(),
    d.getMonth(),
    1
  );

  render();
});

// =========================================
// ANSICHTSWECHSEL
// =========================================

$("month-view").addEventListener("click", () => {
  state.view = "month";
  render();
});

$("list-view").addEventListener("click", () => {
  state.view = "list";
  render();
});

// =========================================
// ALLE MANNSCHAFTEN AN / AUS
// =========================================

$("all-on").addEventListener("click", () => {
  state.feeds.forEach(feed => state.selected.add(feed.id));

  renderFilters();
  render();
});

$("all-off").addEventListener("click", () => {
  state.selected.clear();

  renderFilters();
  render();
});

// =========================================
// NUR HEIMSPIELE
// =========================================

$("home-only").addEventListener("click", () => {
  state.homeOnly = !state.homeOnly;
  render();
});

// =========================================
// AKTUALISIEREN
// =========================================

$("refresh").addEventListener("click", load);

// =========================================
// INITIALISIERUNG
// =========================================

load();
