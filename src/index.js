
import ICAL from "ical.js";

/* =========================================
   BSC SURHEIM – KALENDER BACKEND
   Spiele + Ergebnisse: Vereinsspielplan
   Allgemeine Termine: iCloud
   ========================================= */

const team = (id, name, color, teamId, youth, number) =>
  ({ id, name, color, teamId, youth, number, provider: "mytischtennis" });

const FEEDS = [
  team("herren1", "Herren 1", "#22c55e", "3114154", false, 1),
  team("herren2", "Herren 2", "#facc15", "3117444", false, 2),
  team("herren3", "Herren 3", "#a855f7", "3149543", false, 3),
  team("jugend1", "Jugend 1", "#3b82f6", "3119831", true, 1),
  team("jugend2", "Jugend 2", "#ef4444", "3163485", true, 2),
  {
    id: "allgemein",
    name: "Allgemein",
    color: "#94a3b8",
    provider: "icloud",
    url: "https://p184-caldav.icloud.com/published/2/MjIzNjc1MzM0MjUyMjM2N-Dx2PQOUsVyFnlUSNl_6yWGh0XvFB_ECezSgovIzFlPnO7_cnzLeYzs5yoB9OoxXOQ7FyaEqiTrb4U7mYDVQz0"
  }
];

const CLUB_ID = "416087";
const CACHE_KEY = "bsc-calendar-events-v1";
const LOCK_KEY = "bsc-calendar-refresh-lock";
const VERSION = 5;

const REFRESH_INTERVAL = 55 * 60 * 1000;
const RATE_LIMIT_DELAY = 6 * 60 * 60 * 1000;
const LOCK_DURATION = 120;

const SCHEDULE_URL =
  "https://www.mytischtennis.de/click-tt/ByTTV/26--27/verein/416087/BSC_Surheim/spielplan";

const ROUTE_ID =
  "routes/click-tt+/$association+/$season+/verein.$clubid.$clubname+/spielplan";

const PERIODS = [
  ["2026-09-01", "2026-12-31"],
  ["2027-01-01", "2027-04-30"]
];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": "no-store"
    }
  });

/* =========================================
   ICS EINLESEN
   ========================================= */

function unfoldICS(text) {
  return text.replace(/\r?\n[ \t]/g, "");
}

function formatDateOnly(date) {
  return [
    String(date.year).padStart(4, "0"),
    String(date.month).padStart(2, "0"),
    String(date.day).padStart(2, "0")
  ].join("-");
}

function parseFeed(feed, ics) {
  if (!ics.includes("BEGIN:VCALENDAR")) {
    throw new Error("Ungültige Kalenderdatei");
  }

  const root = new ICAL.Component(
    ICAL.parse(unfoldICS(ics))
  );

  const components = root.getAllSubcomponents("vevent");

  return components.map((component, index) => {
    const event = new ICAL.Event(component);

    const start = event.startDate;
    const end = event.endDate;

    if (!start) return null;

    const allDay = Boolean(start.isDate);

    const jsStart = start.toJSDate();
    const jsEnd = end ? end.toJSDate() : null;

    if (!jsStart || Number.isNaN(jsStart.getTime())) {
      return null;
    }

    const get = name => {
      const prop = component.getFirstProperty(name);
      return prop
        ? String(prop.getFirstValue() ?? "")
        : "";
    };

    return {
      id: `${feed.id}-${event.uid || index}`,
      sourceId: feed.id,
      source: feed.name,
      provider: feed.provider,
      color: feed.color,
      title: event.summary || "Termin",
      description: event.description || "",
      location: event.location || "",
      start: allDay
        ? formatDateOnly(start)
        : jsStart.toISOString(),
      end: end && jsEnd && !Number.isNaN(jsEnd.getTime())
        ? (
            allDay
              ? formatDateOnly(end)
              : jsEnd.toISOString()
          )
        : null,
      allDay,
      status: get("status"),
      url: get("url")
    };
  }).filter(Boolean);
}

/* =========================================
   VEREINSSPIELPLAN
   ========================================= */

function findTeam(meeting, side) {
  if (String(meeting[`team_${side}_club_id`]) !== CLUB_ID) {
    return null;
  }

  const teams = FEEDS.filter(f => f.teamId);

  const byId = teams.find(
    f => f.teamId === String(meeting[`team_${side}_id`])
  );

  if (byId) return byId;

  const youth = /J\d\d|Jugend/i.test(
    `${meeting.league_short_name} ${meeting.league_name}`
  );

  const roman = String(meeting[`team_${side}`])
    .trim()
    .match(/\s(II|III|IV)$/);

  const number = roman
    ? { II: 2, III: 3, IV: 4 }[roman[1]]
    : 1;

  return teams.find(
    f => f.youth === youth && f.number === number
  ) || null;
}

function toEvent(meeting, feed) {
  const start = new Date(meeting.date);

  if (Number.isNaN(start.getTime())) return null;

  const place = meeting.location || {};

  const done =
    meeting.state === "done" ||
    meeting.is_meeting_complete === true;

  const hasScore =
    /^\d+$/.test(String(meeting.matches_won)) &&
    /^\d+$/.test(String(meeting.matches_lost));

  return {
    id: `${feed.id}-${meeting.meeting_id || meeting.date}`,
    sourceId: feed.id,
    source: feed.name,
    provider: feed.provider,
    color: feed.color,
    title: `${meeting.team_home} vs ${meeting.team_away} (${meeting.league_short_name || ""})`,
    description: meeting.round_name || "",
    location: [
      place.label,
      place.street,
      [place.zip, place.city].filter(Boolean).join(" ")
    ].filter(Boolean).join(", "),
    start: start.toISOString(),
    end: new Date(
      start.getTime() + 3 * 60 * 60 * 1000
    ).toISOString(),
    allDay: false,
    result: done && hasScore
      ? `${meeting.matches_won}:${meeting.matches_lost}`
      : null
  };
}

/* =========================================
   FEHLERERKENNUNG
   ========================================= */

function getRetryAfter(response) {
  const seconds = Number(
    response.headers.get("Retry-After")
  );

  return Date.now() + (
    seconds > 0
      ? seconds * 1000
      : RATE_LIMIT_DELAY
  );
}

function isVerificationResponse(response, text = "") {
  const redirect =
    response.headers.get("x-remix-redirect") || "";

  const responseUrl = response.url || "";

  return (
    response.status === 204 ||
    /\/verify(?:\?|$)/i.test(redirect) ||
    /\/verify(?:\?|$)/i.test(responseUrl) ||
    /\/verify(?:\?|$)/i.test(text)
  );
}

function createVerificationError(response) {
  const error = new Error(
    `myTischtennis verlangt eine Verifizierung (HTTP ${response.status}).`
  );

  error.retryAfter = Date.now() + RATE_LIMIT_DELAY;

  return error;
}

/* =========================================
   ZEITRAUM LADEN
   ========================================= */

async function loadPeriod([from, to]) {
  const url = new URL(SCHEDULE_URL);

  url.searchParams.set("_data", ROUTE_ID);
  url.searchParams.set("date_start", from);
  url.searchParams.set("date_end", to);

  const response = await fetch(url.toString(), {
    headers: {
      "accept": "application/json"
    },
    signal: AbortSignal.timeout(30000)
  });

  if (response.status === 429) {
    const error = new Error("myTischtennis: HTTP 429.");
    error.retryAfter = getRetryAfter(response);
    throw error;
  }

  if (response.status === 204) {
    throw createVerificationError(response);
  }

  const text = await response.text();

  if (isVerificationResponse(response, text)) {
    throw createVerificationError(response);
  }

  if (!response.ok) {
    throw new Error(
      `Spielplan: HTTP ${response.status}`
    );
  }

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    const error = new Error(
      `Spielplan nicht lesbar (HTTP ${response.status}, ${text.length} Zeichen).`
    );

    throw error;
  }

  const meetings = Object.values(
    data?.data || {}
  ).filter(Array.isArray).flat();

  return meetings.flatMap(meeting =>
    ["home", "away"].flatMap(side => {
      const feed = findTeam(meeting, side);
      const event = feed && toEvent(meeting, feed);

      return event ? [event] : [];
    })
  );
}

/* =========================================
   ALLE ZEITRÄUME LADEN
   ========================================= */

async function loadSchedule() {
  const events = [];
  const loaded = [];
  const errors = [];
  let retryAfter = 0;

  for (const period of PERIODS) {
    try {
      const result = await loadPeriod(period);

      events.push(...result);
      loaded.push(period);

    } catch (e) {
      errors.push(
        `${period[0]} bis ${period[1]}: ${e.message}`
      );

      if (e.retryAfter) {
        retryAfter = e.retryAfter;
        break;
      }
    }
  }

  return {
    events,
    loaded,
    error: errors.length ? errors.join(" | ") : null,
    retryAfter
  };
}

/* =========================================
   ICLOUD
   ========================================= */

async function loadICloud(feed) {
  const response = await fetch(feed.url, {
    headers: {
      "accept": "text/calendar"
    },
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return parseFeed(feed, await response.text());
}

/* =========================================
   KALENDER AKTUALISIEREN
   ========================================= */

async function refreshCalendar(env, previous) {
  const old = id =>
    (previous?.events || []).filter(
      e => e.sourceId === id
    );

  const oldFeed = id =>
    (previous?.feeds || []).find(
      f => f.id === id
    ) || {};

  let schedule = {
    events: [],
    loaded: [],
    error: null,
    retryAfter: 0
  };

  let retryAfter = previous?.retryAfter || 0;

  if (retryAfter > Date.now()) {
    schedule.error =
      "Automatische Pause nach Verifizierung oder HTTP 429.";
  } else {
    schedule = await loadSchedule();
    retryAfter = schedule.retryAfter;
  }

  // Nur erfolgreich geladene Zeiträume ersetzen alte Daten.
  const covered = event =>
    schedule.loaded.some(([from, to]) => {
      const date = event.start.slice(0, 10);
      return date >= from && date <= to;
    });

  const events = [];
  const feeds = [];

  let successfulUpdates = 0;

  for (const feed of FEEDS) {
    let list = null;
    let error = null;

    if (feed.teamId) {
      // Schon ein erfolgreich geladener Zeitraum reicht.
      // Auch eine leere Ergebnisliste ist ein Erfolg.
      if (schedule.loaded.length > 0) {
        const found = schedule.events.filter(
          event => event.sourceId === feed.id
        );

        list = [
          ...found,
          ...old(feed.id).filter(
            event => !covered(event)
          )
        ];
      }

      error = schedule.error;

    } else {
      try {
        list = await loadICloud(feed);
      } catch (e) {
        error = e.message;
      }
    }

    if (list !== null) {
      successfulUpdates++;
    }

    const current = list !== null
      ? list
      : old(feed.id);

    events.push(...current);

    feeds.push({
      id: feed.id,
      name: feed.name,
      color: feed.color,
      provider: feed.provider,
      count: current.length,
      stale: Boolean(error),
      error,
      lastSuccessAt: list !== null
        ? new Date().toISOString()
        : oldFeed(feed.id).lastSuccessAt || null
    });
  }

  const payload = {
    version: VERSION,

    updatedAt: successfulUpdates
      ? new Date().toISOString()
      : previous?.updatedAt || null,

    attemptedAt: new Date().toISOString(),
    successfulUpdates,
    retryAfter,
    events,
    feeds
  };

  await env.CALENDAR_CACHE.put(
    CACHE_KEY,
    JSON.stringify(payload)
  );

  return payload;
}

/* =========================================
   SICHERES AKTUALISIEREN
   ========================================= */

async function safeRefresh(env) {
  const raw = await env.CALENDAR_CACHE.get(CACHE_KEY);

  const previous = raw
    ? JSON.parse(raw)
    : null;

  const empty = {
    updatedAt: null,
    events: [],
    feeds: []
  };

  if (await env.CALENDAR_CACHE.get(LOCK_KEY)) {
    return previous || empty;
  }

  if (
    previous?.version === VERSION &&
    Date.now() - Date.parse(previous.attemptedAt) <
      REFRESH_INTERVAL
  ) {
    return previous;
  }

  await env.CALENDAR_CACHE.put(
    LOCK_KEY,
    "running",
    {
      expirationTtl: LOCK_DURATION
    }
  );

  try {
    return await refreshCalendar(env, previous);
  } finally {
    await env.CALENDAR_CACHE.delete(LOCK_KEY);
  }
}

/* =========================================
   CLOUDFLARE WORKER
   ========================================= */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/feeds") {
      return json(
        FEEDS.map(({ id, name, color, provider }) => ({
          id,
          name,
          color,
          provider
        }))
      );
    }

    if (url.pathname === "/api/events") {
      const raw = await env.CALENDAR_CACHE.get(
        CACHE_KEY
      );

      const cached = raw
        ? JSON.parse(raw)
        : null;

      return json(
        cached?.version === VERSION
          ? cached
          : await safeRefresh(env)
      );
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", {
      status: 404
    });
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      safeRefresh(env)
    );
  }
};
