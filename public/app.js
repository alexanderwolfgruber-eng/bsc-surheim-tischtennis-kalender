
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

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function sameDay(a, b) {
  return dateKey(a) === dateKey(b);
}
// =========================================
// GANZTÄGIGE UND MEHRTÄGIGE TERMINE
// =========================================

function parseEventDate(value) {
  if (!value) return null;

  // Reine Datumsangaben ohne Zeitzonenverschiebung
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

  if (!e.end) {
    const nextDay = new Date(start);
    nextDay.setDate(nextDay.getDate() + 1);
    return nextDay;
  }

  return parseEventDate(e.end);
}

// Prüfen, ob ein Termin an einem bestimmten Tag stattfindet
function eventOccursOnDay(e, day) {
  const start = getEventStart(e);

  if (!start) return false;

  if (!e.allDay) {
    return sameDay(start, day);
  }

  const end = getEventEnd(e);

  // iCalendar-Enddatum ist exklusiv
  return day >= start && day < end;
}

// Lesbare Anzeige des Datumsbereichs
function eventDateLabel(e) {
  const start = getEventStart(e);
  const end = getEventEnd(e);

  if (!e.allDay) {
    return fmtDate.format(start);
  }

  const lastDay = new Date(end);
  lastDay.setDate(lastDay.getDate() - 1);

  if (sameDay(start, lastDay)) {
    return fmtDate.format(start);
  }

  return `${fmtDate.format(start)} bis ${
    new Intl.DateTimeFormat("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    }).format(lastDay)
  }`;
}
// =========================================
// HEIMSPIELE ERKENNEN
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

      if (!start) return false;

      const isSelectedTeam = state.selected.has(e.sourceId);
      const isHomeMatch = !state.homeOnly || isHome(e);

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
      data-id="${feed.id}"
      style="--team:${feed.color}"
    >
      <span class="swatch"></span>${feed.name}
    </button>
  `).join("");

  $("team-filters").querySelectorAll("button").forEach(button => {
    button.addEventListener("click", () => {
      const id = button.dataset.id;

      state.selected.has(id)
        ? state.selected.delete(id)
        : state.selected.add(id);

      renderFilters();
      render();
    });
  });

  $("legend").innerHTML = state.feeds
    .filter(f => state.selected.has(f.id))
    .map(f => `
      <span class="legend-item" style="--team:${f.color}">
        <i></i>${f.name}
      </span>
    `).join("");
}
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

  $("month-shortcuts").querySelectorAll("button").forEach(b => {
    b.addEventListener("click", () => {
      state.date = new Date(
        state.date.getFullYear(),
        state.date.getMonth() + Number(b.dataset.offset),
        1
      );

      render();
    });
  });
}

// =========================================
// TERMIN-KARTEN
// =========================================

function eventChip(e) {
  const time = e.allDay
    ? ""
    : fmtTime.format(new Date(e.start));

  const title = e.title
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `
    <div
      class="event"
      title="${title}"
      style="--event-color:${e.color}"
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
    .map(d => `<div class="weekday">${d}</div>`);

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

  // Kalender anzeigen
  $("calendar-grid").style.removeProperty("display");
  $("calendar-grid").hidden = false;

  // Liste ausblenden
  $("event-list").style.setProperty("display", "none", "important");
  $("event-list").hidden = true;
}

// =========================================
// LISTENANSICHT
// =========================================

function renderList(events) {
  if (!events.length) {
    $("event-list").innerHTML =
      '<div class="empty">Keine Termine in diesem Monat.</div>';
  } else {
    let last = "";

    $("event-list").innerHTML = events.map(e => {
      const d = new Date(e.start);
      const key = dateKey(d);

      const heading = key !== last
        ? `<div class="list-day">${fmtDate.format(d)}</div>`
        : "";

      last = key;

      return `
        ${heading}
        <div
          class="list-event"
          style="--event-color:${e.color}"
        >
          <div class="details">
            <strong>${e.title}</strong>
            <small>
              ${e.allDay
  ? `Ganztägig · ${eventDateLabel(e)}`
  : fmtTime.format(d)}
              · ${e.source}
              ${e.location ? " · " + e.location : ""}
            </small>
          </div>
        </div>
      `;
    }).join("");
  }

  // Kalender vollständig ausblenden
  $("calendar-grid").style.setProperty("display", "none", "important");
  $("calendar-grid").hidden = true;

  // Liste anzeigen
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

  const staleFeeds = state.feeds.filter(f => f.stale);

  $("notice").hidden = !staleFeeds.length;

  $("notice").textContent = staleFeeds.length
    ? `Einige Kalender konnten nicht aktualisiert werden. Die zuletzt gespeicherten Termine bleiben erhalten: ${staleFeeds.map(f => f.name).join(", ")}.`
    : "";
}

// =========================================
// KALENDERDATEN LADEN
// =========================================

async function load() {
  $("updated").textContent = "Kalenderdaten werden geladen …";

  try {
    const response = await fetch("/api/events");

    if (!response.ok) {
      throw new Error(`Serverfehler ${response.status}`);
    }

    const data = await response.json();

    state.events = data.events || [];
    state.feeds = data.feeds || [];

    if (!state.selected.size) {
      state.feeds.forEach(f => state.selected.add(f.id));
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
  }
}

// =========================================
// BUTTONS UND BEDIENUNG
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

$("month-view").addEventListener("click", () => {
  state.view = "month";
  render();
});

$("list-view").addEventListener("click", () => {
  state.view = "list";
  render();
});

$("all-on").addEventListener("click", () => {
  state.feeds.forEach(f => state.selected.add(f.id));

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

  $("home-only").classList.toggle(
    "active",
    state.homeOnly
  );

  $("home-only").textContent = state.homeOnly
    ? "Alle Spiele anzeigen"
    : "Nur Heimspiele";

  render();
  updateViewVisibility();
});

// =========================================
// AKTUALISIEREN
// =========================================

$("refresh").addEventListener("click", load);

// =========================================
// INITIALISIERUNG
// =========================================

load();
