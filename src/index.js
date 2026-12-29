
import ICAL from "ical.js";

const FEEDS = [
  { id: "herren1", name: "Herren 1", color: "#22c55e", provider: "mytischtennis", url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3114154&groupUrlId=523893" },
  { id: "herren2", name: "Herren 2", color: "#facc15", provider: "mytischtennis", url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3117444&groupUrlId=524212" },
  { id: "herren3", name: "Herren 3", color: "#a855f7", provider: "mytischtennis", url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3149543&groupUrlId=529837" },
  { id: "jugend1", name: "Jugend 1", color: "#3b82f6", provider: "mytischtennis", url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3119831&groupUrlId=524312" },
  { id: "jugend2", name: "Jugend 2", color: "#ef4444", provider: "mytischtennis", url: "https://www.mytischtennis.de/community/exportICSCalendar?teamIds=3163485&groupUrlId=524481" },
  { id: "allgemein", name: "Allgemein", color: "#94a3b8", provider: "icloud", url: "https://p184-caldav.icloud.com/published/2/MjIzNjc1MzM0MjUyMjM2N-Dx2PQOUsVyFnlUSNl_6yWGh0XvFB_ECezSgovIzFlPnO7_cnzLeYzs5yoB9OoxXOQ7FyaEqiTrb4U7mYDVQz0" }
];

const CACHE_KEY = "bsc-calendar-events-v1";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=60"
  }
});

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

// =========================================
// ICS-KALENDER EINLESEN
// =========================================

function parseFeed(feed, ics) {
  const root = new ICAL.Component(ICAL.parse(unfoldICS(ics)));

  return root.getAllSubcomponents("vevent").map((component, index) => {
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

    const get = (name) => {
      const prop = component.getFirstProperty(name);
      return prop ? String(prop.getFirstValue() ?? "") : "";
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

// =========================================
// KALENDER AKTUALISIEREN
// =========================================

async function refreshCalendar(env) {
  const previousRaw = await env.CALENDAR_CACHE.get(CACHE_KEY);
  const previous = previousRaw ? JSON.parse(previousRaw) : null;

  const oldEvents = previous?.events || [];

  const results = [];
  let successfulUpdates = 0;

  for (const feed of FEEDS) {
    try {
      const response = await fetch(feed.url, {
        headers: {
          "user-agent": "BSC-Surheim-Kalender/1.0"
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const ics = await response.text();
      const events = parseFeed(feed, ics);

      // Erfolgreich geladene Termine übernehmen
      results.push({
        id: feed.id,
        name: feed.name,
        color: feed.color,
        provider: feed.provider,
        count: events.length,
        stale: false,
        error: null,
        events
      });

      successfulUpdates++;

    } catch (error) {
      // Bei Fehlern bisherige Termine behalten
      const oldEventsForFeed = oldEvents.filter(
        event => event.sourceId === feed.id
      );

      results.push({
        id: feed.id,
        name: feed.name,
        color: feed.color,
        provider: feed.provider,
        count: oldEventsForFeed.length,
        stale: true,
        error: error.message,
        events: oldEventsForFeed
      });
    }

    // Kleine Pause zwischen den Anfragen
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  const payload = {
    updatedAt: successfulUpdates > 0
      ? new Date().toISOString()
      : previous?.updatedAt || null,

    attemptedAt: new Date().toISOString(),

    events: results.flatMap(result => result.events),

    feeds: results.map(({ events, ...feed }) => feed)
  };

  // Nur speichern, wenn mindestens ein Kalender erfolgreich geladen wurde
  if (successfulUpdates > 0 || !previous) {
    await env.CALENDAR_CACHE.put(
      CACHE_KEY,
      JSON.stringify(payload)
    );
  }

  return payload;
}

// =========================================
// CLOUDFLARE WORKER
// =========================================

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

    // Kalenderübersicht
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

    // Kalendertermine
    if (url.pathname === "/api/events") {
      let raw = await env.CALENDAR_CACHE.get(CACHE_KEY);

      // Erstmalige Befüllung
      if (!raw) {
        const payload = await refreshCalendar(env);
        return json(payload);
      }

      return json(JSON.parse(raw));
    }

    // Statische Website ausliefern
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", {
      status: 404
    });
  },

  // Automatische Aktualisierung
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(refreshCalendar(env));
  }
};
