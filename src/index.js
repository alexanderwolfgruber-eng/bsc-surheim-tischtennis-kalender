
import ICAL from "ical.js";

/* =========================================
   BSC SURHEIM – KALENDER BACKEND
   ========================================= */

const FEEDS = [
  {
    id: "herren1",
    name: "Herren 1",
    color: "#22c55e",
    provider: "mytischtennis",
    url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3114154&groupUrlId=523893"
  },
  {
    id: "herren2",
    name: "Herren 2",
    color: "#facc15",
    provider: "mytischtennis",
    url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3117444&groupUrlId=524212"
  },
  {
    id: "herren3",
    name: "Herren 3",
    color: "#a855f7",
    provider: "mytischtennis",
    url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3149543&groupUrlId=529837"
  },
  {
    id: "jugend1",
    name: "Jugend 1",
    color: "#3b82f6",
    provider: "mytischtennis",
    url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3119831&groupUrlId=524312"
  },
  {
    id: "jugend2",
    name: "Jugend 2",
    color: "#ef4444",
    provider: "mytischtennis",
    url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3163485&groupUrlId=524481"
  },
  {
    id: "allgemein",
    name: "Allgemein",
    color: "#94a3b8",
    provider: "icloud",
    url: "https://p184-caldav.icloud.com/published/2/MjIzNjc1MzM0MjUyMjM2N-Dx2PQOUsVyFnlUSNl_6yWGh0XvFB_ECezSgovIzFlPnO7_cnzLeYzs5yoB9OoxXOQ7FyaEqiTrb4U7mYDVQz0"
  }
];

/* =========================================
   EINSTELLUNGEN
   ========================================= */

const CACHE_KEY = "bsc-calendar-events-v1";
const LOCK_KEY = "bsc-calendar-refresh-lock";

const REFRESH_INTERVAL = 60 * 60 * 1000;
const MATCH_RESULTS_REFRESH_INTERVAL = 6 * 60 * 60 * 1000;

const REQUEST_DELAY = 5000;
const RATE_LIMIT_DELAY = 30 * 60 * 1000;
const LOCK_DURATION = 15 * 60;

const RESULTS_URL =
  "https://www.mytischtennis.de/click-tt/ByTTV/26--27/verein/416087/BSC_Surheim/spielplan";

const RESULTS_ROUTE_ID =
  "routes/click-tt+/$association+/$season+/verein.$clubid.$clubname+/spielplan";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": "no-store"
    }
  });

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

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
   SPIELERGEBNISSE – HILFSFUNKTIONEN
   ========================================= */

function getTeamIdFromFeed(feed) {
  const match = feed.url.match(/[?&]teamIds=(\d+)/);
  return match ? match[1] : null;
}

function getEventDateKey(event) {
  if (!event?.start) return null;
  return String(event.start).slice(0, 10);
}

function getMeetingDateKey(meeting) {
  if (!meeting?.date) return null;
  return String(meeting.date).slice(0, 10);
}

function buildMatchResultMap(meetings) {
  const resultMap = {};
  const teamIdToFeed = new Map();

  FEEDS
    .filter(feed => feed.provider === "mytischtennis")
    .forEach(feed => {
      const teamId = getTeamIdFromFeed(feed);

      if (teamId) {
        teamIdToFeed.set(String(teamId), feed.id);
      }
    });

  let completedMeetings = 0;
  let matchedMeetings = 0;

  for (const meeting of meetings) {
    if (!meeting || typeof meeting !== "object") {
      continue;
    }

    const state = String(meeting.state || "").toLowerCase();

    const isComplete =
      state === "done" ||
      meeting.is_meeting_complete === true;

    if (!isComplete) continue;

    const homeScore = String(meeting.matches_won ?? "").trim();
    const awayScore = String(meeting.matches_lost ?? "").trim();

    if (
      !/^\d+$/.test(homeScore) ||
      !/^\d+$/.test(awayScore)
    ) {
      continue;
    }

    const dateKey = getMeetingDateKey(meeting);

    if (!dateKey) continue;

    completedMeetings++;

    const homeTeamId = String(meeting.team_home_id ?? "");
    const awayTeamId = String(meeting.team_away_id ?? "");

    const homeFeedId = teamIdToFeed.get(homeTeamId);
    const awayFeedId = teamIdToFeed.get(awayTeamId);

    const result = `${homeScore}:${awayScore}`;

    const resultData = {
      result,
      homeTeam: meeting.team_home || "",
      awayTeam: meeting.team_away || "",
      meetingId: meeting.meeting_id || null,
      date: dateKey
    };

    let matched = false;

    if (homeFeedId) {
      resultMap[`${homeFeedId}|${dateKey}`] = resultData;
      matched = true;
    }

    if (awayFeedId) {
      resultMap[`${awayFeedId}|${dateKey}`] = resultData;
      matched = true;
    }

    if (matched) matchedMeetings++;
  }

  return {
    resultMap,
    completedMeetings,
    matchedMeetings
  };
}

/* =========================================
   SPIELERGEBNISSE ABRUFEN
   ========================================= */

async function refreshMatchResults(previous, force = false) {
  const oldResults = previous?.matchResults || {};
  const oldUpdatedAt = previous?.matchResultsUpdatedAt || null;
  const oldAttemptedAt = previous?.matchResultsAttemptedAt || null;

  const now = Date.now();

  if (
    !force &&
    oldAttemptedAt &&
    now - new Date(oldAttemptedAt).getTime()
      < MATCH_RESULTS_REFRESH_INTERVAL
  ) {
    return {
      matchResults: oldResults,
      matchResultsUpdatedAt: oldUpdatedAt,
      matchResultsAttemptedAt: oldAttemptedAt,
      matchResultsError: previous?.matchResultsError || null,
      matchResultsDebug: previous?.matchResultsDebug || null
    };
  }

  try {
    const url = new URL(RESULTS_URL);
    url.searchParams.set("_data", RESULTS_ROUTE_ID);

    const response = await fetch(url.toString(), {
      headers: {
        "user-agent": "BSC-Surheim-Kalender/2.0",
        "accept": "application/json, text/plain, */*"
      },
      signal: AbortSignal.timeout(20000)
    });

    if (response.status === 429) {
      throw new Error(
        "HTTP 429 – MyTischtennis begrenzt die Ergebnisabfrage."
      );
    }

    if (!response.ok) {
      throw new Error(`Ergebnisabfrage: HTTP ${response.status}`);
    }

    const data = await response.json();

    const meetings =
      data?.data?.meetings ||
      data?.meetings ||
      [];

    if (!Array.isArray(meetings)) {
      throw new Error("Unerwartetes Format der Ergebnisdaten.");
    }

    const {
      resultMap,
      completedMeetings,
      matchedMeetings
    } = buildMatchResultMap(meetings);

    const resultCount = Object.keys(resultMap).length;

    const debug = {
      responseKeys: Object.keys(data || {}),
      dataKeys: Object.keys(data?.data || {}),
      meetingsCount: meetings.length,
      completedMeetings,
      matchedMeetings,
      resultCount,
      checkedAt: new Date().toISOString()
    };

    if (resultCount === 0) {
      throw new Error(
        `Keine verwertbaren Spielergebnisse gefunden. ` +
        `Spiele in Antwort: ${meetings.length}, ` +
        `abgeschlossene Spiele: ${completedMeetings}, ` +
        `zugeordnete Spiele: ${matchedMeetings}.`
      );
    }

    return {
      matchResults: resultMap,
      matchResultsUpdatedAt: new Date().toISOString(),
      matchResultsAttemptedAt: new Date().toISOString(),
      matchResultsError: null,
      matchResultsDebug: debug
    };

  } catch (error) {
    return {
      matchResults: oldResults,
      matchResultsUpdatedAt: oldUpdatedAt,
      matchResultsAttemptedAt: new Date().toISOString(),
      matchResultsError:
        error.message || "Ergebnisse konnten nicht geladen werden.",
      matchResultsDebug: {
        error: error.message || String(error),
        checkedAt: new Date().toISOString()
      }
    };
  }
}

/* =========================================
   ERGEBNISSE DEN TERMINEINTRÄGEN ZUORDNEN
   ========================================= */

function attachMatchResults(events, matchResults) {
  return events.map(event => {
    if (event.provider !== "mytischtennis") {
      return event;
    }

    const dateKey = getEventDateKey(event);

    if (!dateKey) return event;

    const key = `${event.sourceId}|${dateKey}`;
    const resultData = matchResults?.[key];

    if (!resultData) return event;

    return {
      ...event,
      result: resultData.result,
      matchHome: resultData.homeTeam,
      matchAway: resultData.awayTeam,
      meetingId: resultData.meetingId
    };
  });
}

/* =========================================
   RETRY-AFTER AUSLESEN
   ========================================= */

function getRetryAfter(response) {
  const header = response.headers.get("Retry-After");

  if (header) {
    const seconds = Number(header);

    if (Number.isFinite(seconds) && seconds > 0) {
      return Date.now() + seconds * 1000;
    }

    const date = Date.parse(header);

    if (Number.isFinite(date) && date > Date.now()) {
      return date;
    }
  }

  return Date.now() + RATE_LIMIT_DELAY;
}

/* =========================================
   VORHANDENE TERMINE BEHALTEN
   ========================================= */

function getOldEvents(previous, feedId) {
  return (previous?.events || []).filter(
    event => event.sourceId === feedId
  );
}

function getOldFeed(previous, feedId) {
  return (previous?.feeds || []).find(
    feed => feed.id === feedId
  ) || {};
}

/* =========================================
   EINZELNEN KALENDER ABRUFEN
   ========================================= */

async function refreshFeed(feed, previous) {
  const now = Date.now();
  const oldFeed = getOldFeed(previous, feed.id);
  const oldEvents = getOldEvents(previous, feed.id);

  if (oldFeed.retryAfter && now < oldFeed.retryAfter) {
    return {
      ...oldFeed,
      id: feed.id,
      name: feed.name,
      color: feed.color,
      provider: feed.provider,
      count: oldEvents.length,
      stale: true,
      error: "Wartezeit nach HTTP 429. Erneuter Versuch später.",
      events: oldEvents
    };
  }

  try {
    const response = await fetch(feed.url, {
      headers: {
        "user-agent": "BSC-Surheim-Kalender/2.0",
        "accept": "text/calendar, text/plain;q=0.9"
      },
      signal: AbortSignal.timeout(20000)
    });

    if (response.status === 429) {
      const retryAfter = getRetryAfter(response);

      return {
        id: feed.id,
        name: feed.name,
        color: feed.color,
        provider: feed.provider,
        count: oldEvents.length,
        stale: true,
        error: "HTTP 429 – MyTischtennis begrenzt die Anfragen.",
        retryAfter,
        lastSuccessAt: oldFeed.lastSuccessAt || null,
        events: oldEvents
      };
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const ics = await response.text();
    const events = parseFeed(feed, ics);

    return {
      id: feed.id,
      name: feed.name,
      color: feed.color,
      provider: feed.provider,
      count: events.length,
      stale: false,
      error: null,
      retryAfter: null,
      lastSuccessAt: new Date().toISOString(),
      events
    };

  } catch (error) {
    return {
      id: feed.id,
      name: feed.name,
      color: feed.color,
      provider: feed.provider,
      count: oldEvents.length,
      stale: true,
      error: error.message || "Unbekannter Fehler",
      retryAfter: oldFeed.retryAfter || null,
      lastSuccessAt: oldFeed.lastSuccessAt || null,
      events: oldEvents
    };
  }
}

/* =========================================
   ALLE KALENDER AKTUALISIEREN
   ========================================= */

async function refreshCalendar(env) {
  const previousRaw = await env.CALENDAR_CACHE.get(CACHE_KEY);

  const previous = previousRaw
    ? JSON.parse(previousRaw)
    : null;

  const results = [];

  for (let i = 0; i < FEEDS.length; i++) {
    const feed = FEEDS[i];
    const result = await refreshFeed(feed, previous);

    results.push(result);

    if (i < FEEDS.length - 1) {
      await sleep(REQUEST_DELAY);
    }
  }

  const resultData = await refreshMatchResults(previous);

  const successfulUpdates = results.filter(
    result => !result.stale
  ).length;

  const allEvents = results.flatMap(result => result.events);

  const eventsWithResults = attachMatchResults(
    allEvents,
    resultData.matchResults
  );

  const oldUpdatedAt = previous?.updatedAt || null;

  const payload = {
    updatedAt: successfulUpdates > 0
      ? new Date().toISOString()
      : oldUpdatedAt,

    attemptedAt: new Date().toISOString(),
    successfulUpdates,

    matchResults: resultData.matchResults,
    matchResultsUpdatedAt: resultData.matchResultsUpdatedAt,
    matchResultsAttemptedAt: resultData.matchResultsAttemptedAt,
    matchResultsError: resultData.matchResultsError,
    matchResultsDebug: resultData.matchResultsDebug,

    events: eventsWithResults,
    feeds: results.map(({ events, ...feed }) => feed)
  };

  await env.CALENDAR_CACHE.put(
    CACHE_KEY,
    JSON.stringify(payload)
  );

  return payload;
}

/* =========================================
   NUR SPIELERGEBNISSE AKTUALISIEREN
   ========================================= */

async function refreshResultsOnly(env) {
  const existingLock = await env.CALENDAR_CACHE.get(LOCK_KEY);

  if (existingLock) {
    return {
      error: "Eine Kalenderaktualisierung läuft bereits. Bitte später erneut versuchen."
    };
  }

  const previousRaw = await env.CALENDAR_CACHE.get(CACHE_KEY);

  if (!previousRaw) {
    return {
      error: "Es sind noch keine Kalenderdaten im Cache vorhanden. Bitte zuerst /api/events aufrufen."
    };
  }

  const previous = JSON.parse(previousRaw);

  await env.CALENDAR_CACHE.put(
    LOCK_KEY,
    "running",
    { expirationTtl: LOCK_DURATION }
  );

  try {
    // force=true umgeht hier bewusst die 6-Stunden-Sperre.
    const resultData = await refreshMatchResults(previous, true);

    const eventsWithResults = attachMatchResults(
      previous.events || [],
      resultData.matchResults
    );

    const payload = {
      ...previous,
      matchResults: resultData.matchResults,
      matchResultsUpdatedAt: resultData.matchResultsUpdatedAt,
      matchResultsAttemptedAt: resultData.matchResultsAttemptedAt,
      matchResultsError: resultData.matchResultsError,
      matchResultsDebug: resultData.matchResultsDebug,
      events: eventsWithResults
    };

    await env.CALENDAR_CACHE.put(
      CACHE_KEY,
      JSON.stringify(payload)
    );

    return {
      success: !resultData.matchResultsError,
      matchResultsCount: Object.keys(
        resultData.matchResults || {}
      ).length,
      matchResultsError: resultData.matchResultsError,
      matchResultsDebug: resultData.matchResultsDebug,
      matchResultsUpdatedAt: resultData.matchResultsUpdatedAt
    };

  } finally {
    await env.CALENDAR_CACHE.delete(LOCK_KEY);
  }
}

/* =========================================
   AKTUALISIERUNG MIT SPERRSCHUTZ
   ========================================= */

async function safeRefresh(env, force = false) {
  const previousRaw = await env.CALENDAR_CACHE.get(CACHE_KEY);

  const previous = previousRaw
    ? JSON.parse(previousRaw)
    : null;

  const existingLock = await env.CALENDAR_CACHE.get(LOCK_KEY);

  if (existingLock) {
    return previous || {
      updatedAt: null,
      attemptedAt: null,
      events: [],
      feeds: []
    };
  }

  if (
    !force &&
    previous?.attemptedAt &&
    Date.now() - new Date(previous.attemptedAt).getTime()
      < REFRESH_INTERVAL
  ) {
    return previous;
  }

  await env.CALENDAR_CACHE.put(
    LOCK_KEY,
    "running",
    { expirationTtl: LOCK_DURATION }
  );

  try {
    return await refreshCalendar(env);
  } finally {
    await env.CALENDAR_CACHE.delete(LOCK_KEY);
  }
}

/* =========================================
   CLOUDFLARE WORKER
   ========================================= */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "content-type"
        }
      });
    }

    // Mannschaften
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

    // Nur Spielergebnisse aktualisieren
    if (url.pathname === "/api/results-refresh") {
      const result = await refreshResultsOnly(env);

      if (result.error) {
        return json(result, 409);
      }

      return json(result);
    }

    // Kalendertermine
    if (url.pathname === "/api/events") {
      let raw = await env.CALENDAR_CACHE.get(CACHE_KEY);

      if (!raw) {
        const payload = await safeRefresh(env, true);
        return json(payload);
      }

      return json(JSON.parse(raw));
    }

    // Statische Website
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", {
      status: 404
    });
  },

  // Automatische Aktualisierung
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      safeRefresh(env)
    );
  }
};
