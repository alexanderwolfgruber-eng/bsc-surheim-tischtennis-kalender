import ICAL from "ical.js";

/* =========================================
   BSC SURHEIM – KALENDER BACKEND
   Spiele + Ergebnisse: public/spielplan.csv (Export aus myTischtennis)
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
const VERSION = 8;

const REFRESH_INTERVAL = 11 * 60 * 60 * 1000;
const RATE_LIMIT_DELAY = 6 * 60 * 60 * 1000;
const VERIFY_DELAY = 11 * 60 * 60 * 1000;
const LOCK_DURATION = 120;

// false = Spielplan nicht automatisch abrufen, nur die CSV-Datei nutzen
const AUTO_SCHEDULE = false;

const SCHEDULE_URL =
  "https://www.mytischtennis.de/click-tt/ByTTV/26--27/verein/416087/BSC_Surheim/spielplan";
const ROUTE_ID =
  "routes/click-tt+/$association+/$season+/verein.$clubid.$clubname+/spielplan";
// Halbserien getrennt abfragen (Vorrunde wie im Test)
const PERIODS = [
  ["2026-09-01", "2026-12-31"],
  ["2027-01-01", "2027-05-31"]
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
   VEREINSSPIELPLAN AUS DER CSV-DATEI
   ========================================= */

// "15.09.2026 19:45" (deutsche Zeit) in einen Zeitpunkt umrechnen
function berlinDate(value) {
  const m = String(value).match(/^(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)/);
  if (!m) return null;
  const wall = Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5]);
  const zone = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin", hour: "2-digit", hourCycle: "h23"
  });
  const summer = Number(zone.format(wall - 2 * 3600000)) === +m[4];
  return new Date(wall - (summer ? 2 : 1) * 3600000);
}

// Der Export ist Windows-1252, neu gespeicherte Dateien evtl. UTF-8
function decodeCsv(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return Array.from(new Uint8Array(buffer), b => String.fromCharCode(b)).join("");
  }
}

function parseSchedule(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const head = (lines.shift() || "").split(";");
  if (head[0] !== "Termin") return [];

  return lines.map(line => {
    const cells = line.split(";");
    const row = Object.fromEntries(head.map((name, i) => [name, cells[i] || ""]));

    const home = row.HeimVereinNr === CLUB_ID;
    const side = home ? "Heim" : "Gast";
    if (!home && row.GastVereinNr !== CLUB_ID) return null;
    if ([row.HeimMannschaft, row.GastMannschaft].includes("spielfrei")) return null;

    const youth = row[`${side}MannschaftAltersklasse`].startsWith("Jugend");
    const number = Number(row[`${side}MannschaftNr`]);
    const feed = FEEDS.find(f => f.youth === youth && f.number === number);
    const start = berlinDate(row.Termin);
    if (!feed || !start) return null;

    const cup = row.Meisterschaft.includes("Pokal");
    const month = Number(row.Termin.slice(3, 5));
    const round = !youth ? null : month >= 8 ? "vr" : "rr";
    // "Bezirksklasse B Erwachsene" kurz als "BK B"
    const league = cup
      ? "Pokal"
      : row.Liga.replace(/^Bezirksklasse (\w).*$/, "BK $1");
    const played =
      /^\d+$/.test(row.SpieleHeim) && /^\d+$/.test(row.SpieleGast) &&
      Number(row.SpieleHeim) + Number(row.SpieleGast) > 0;

    return {
      id: `csv-${feed.id}-${cup ? "p" : row.Runde}-${row.HeimVereinNr}-${row.HeimMannschaftNr}-${row.GastVereinNr}-${row.GastMannschaftNr}`,
      sourceId: feed.id,
      source: round
        ? `${feed.name} · ${round === "vr" ? "Vorrunde" : "Rückrunde"}`
        : feed.name,
      round,
      reportUrl: null,
      provider: feed.provider,
      color: feed.color,
      title: `${row.HeimMannschaft.replace(/\s+/g, " ")} vs ${row.GastMannschaft.replace(/\s+/g, " ")} (${league}${round ? ` · ${round === "vr" ? "Vorr." : "Rückr."}` : ""})`,
      description: row.Staffel,
      location: [
        row.HalleName,
        row.HalleStrasse,
        `${row.HallePLZ} ${row.HalleOrt}`.trim()
      ].filter(Boolean).join(", "),
      start: start.toISOString(),
      end: new Date(start.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      allDay: false,
      result: played ? `${row.SpieleHeim}:${row.SpieleGast}` : null
    };
  }).filter(Boolean);
}

// Spiele aus der CSV-Datei ersetzen die gespeicherten Spiele
async function withSchedule(env, data) {
  let matches = [];

  try {
    const response = await env.ASSETS.fetch("https://assets.local/spielplan.csv");
    if (response.ok) matches = parseSchedule(decodeCsv(await response.arrayBuffer()));
  } catch (error) {
    console.warn("spielplan.csv nicht lesbar:", error);
  }

  if (!matches.length) return data;

  const teams = new Set(matches.map(e => e.sourceId));

  // Bereits bekannte Links zu Spielberichten übernehmen
  const day = e => `${e.sourceId}-${e.start.slice(0, 10)}`;
  const reports = new Map(
    (data.events || []).filter(e => e.reportUrl).map(e => [day(e), e.reportUrl])
  );
  matches.forEach(e => { if (e.result) e.reportUrl = reports.get(day(e)) || null; });

  return {
    ...data,
    resultsUntil: matches.filter(e => e.result).map(e => e.start).sort().pop() || null,
    events: [...(data.events || []).filter(e => !teams.has(e.sourceId)), ...matches],
    feeds: FEEDS.map(({ id, name, color, provider }) => {
      const old = (data.feeds || []).find(f => f.id === id) || {};
      return teams.has(id)
        ? {
            id, name, color, provider,
            count: matches.filter(e => e.sourceId === id).length,
            stale: false, error: null, lastSuccessAt: null
          }
        : { ...old, id, name, color, provider };
    })
  };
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
   VEREINSSPIELPLAN
   ========================================= */

// Ordnet ein Spiel der eigenen Mannschaft zu (auch Pokal)
function findTeam(meeting, side) {
  if (String(meeting[`team_${side}_club_id`]) !== CLUB_ID) return null;

  const teams = FEEDS.filter(f => f.teamId);
  const byId = teams.find(f => f.teamId === String(meeting[`team_${side}_id`]));
  if (byId) return byId;

  const youth = /J\d\d|Jugend/i.test(
    `${meeting.league_short_name} ${meeting.league_name}`
  );
  const roman = String(meeting[`team_${side}`]).trim().match(/\s(II|III|IV)$/);
  const number = roman ? { II: 2, III: 3, IV: 4 }[roman[1]] : 1;

  return teams.find(f => f.youth === youth && f.number === number) || null;
}

function toEvent(meeting, feed) {
  const start = new Date(meeting.date);
  if (Number.isNaN(start.getTime())) return null;

  const place = meeting.location || {};
  // Jugend: Vorrunde bis Dezember, Rückrunde ab Januar
  const round = !feed.youth ? null : start.getMonth() >= 7 ? "vr" : "rr";
  const done =
    meeting.state === "done" || meeting.is_meeting_complete === true;
  const hasScore =
    /^\d+$/.test(String(meeting.matches_won)) &&
    /^\d+$/.test(String(meeting.matches_lost));

  return {
    id: `${feed.id}-${meeting.meeting_id || meeting.date}`,
    sourceId: feed.id,
    source: round
      ? `${feed.name} · ${round === "vr" ? "Vorrunde" : "Rückrunde"}`
      : feed.name,
    round,
    reportUrl: done ? meeting.pdf_url || null : null,
    provider: feed.provider,
    color: feed.color,
    title: `${meeting.team_home} vs ${meeting.team_away} (${meeting.league_short_name || ""}${round ? ` · ${round.toUpperCase().replace("VR", "Vorr.").replace("RR", "Rückr.")}` : ""})`,
    description: meeting.round_name || "",
    location: [
      place.label,
      place.street,
      [place.zip, place.city].filter(Boolean).join(" ")
    ].filter(Boolean).join(", "),
    start: start.toISOString(),
    end: new Date(start.getTime() + 2 * 60 * 60 * 1000).toISOString(),
    allDay: false,
    result: done && hasScore
      ? `${meeting.matches_won}:${meeting.matches_lost}`
      : null
  };
}

async function loadPeriod([from, to]) {
  const url = new URL(SCHEDULE_URL);
  url.searchParams.set("_data", ROUTE_ID);
  url.searchParams.set("date_start", from);
  url.searchParams.set("date_end", to);

  // Ohne eigene Header: so hat der Test funktioniert
  const response = await fetch(url.toString());

  if (!response.ok) {
    const error = new Error(`Spielplan: HTTP ${response.status}`);
    if (response.status === 429) error.retryAfter = getRetryAfter(response);
    throw error;
  }

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    const target = response.headers.get("x-remix-redirect");
    // Verifizierungsseite: nicht weiter anfragen, sondern pausieren
    if (target?.startsWith("/verify")) {
      const blocked = new Error(
        "myTischtennis verlangt eine Verifizierung. Neuer Versuch beim nächsten geplanten Abruf."
      );
      blocked.retryAfter = Date.now() + VERIFY_DELAY;
      throw blocked;
    }
    throw new Error(
      `Spielplan nicht lesbar (HTTP ${response.status}, ${text.length} Zeichen` +
      (target ? `, Weiterleitung: ${target}` : "") + ")"
    );
  }

  // Antwort ist nach Datum gruppiert
  const meetings = Object.values(data?.data || {}).filter(Array.isArray).flat();

  return meetings.flatMap(meeting =>
    ["home", "away"].flatMap(side => {
      const feed = findTeam(meeting, side);
      const event = feed && toEvent(meeting, feed);
      return event ? [event] : [];
    })
  );
}

async function loadSchedule(periods) {
  const events = [];
  const loaded = [];
  let error = null;
  let retryAfter = 0;

  for (const period of periods) {
    try {
      events.push(...await loadPeriod(period));
      loaded.push(period);
    } catch (e) {
      error = `${period[0]} bis ${period[1]}: ${e.message}`;
      retryAfter = e.retryAfter || 0;
      if (retryAfter) break;
    }
  }

  return { events, loaded, error, retryAfter };
}

function getRetryAfter(response) {
  const seconds = Number(response.headers.get("Retry-After"));
  return Date.now() + (seconds > 0 ? seconds * 1000 : RATE_LIMIT_DELAY);
}

/* =========================================
   AKTUALISIEREN
   ========================================= */

async function loadICloud(feed) {
  const response = await fetch(feed.url, {
    headers: { "accept": "text/calendar" },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseFeed(feed, await response.text());
}

async function refreshCalendar(env, previous) {
  const old = id => (previous?.events || []).filter(e => e.sourceId === id);
  const oldFeed = id => (previous?.feeds || []).find(f => f.id === id) || {};

  let schedule = { events: [], loaded: [], error: null };
  let retryAfter = previous?.retryAfter || 0;

  if (!AUTO_SCHEDULE) {
    // Spiele kommen aus der CSV-Datei
  } else if (retryAfter > Date.now()) {
    schedule.error = "Pause, weil myTischtennis Anfragen bremst.";
  } else {
    // Abgeschlossene Halbserie nach 14 Tagen nicht mehr neu abrufen
    const limit = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000)
      .toISOString().slice(0, 10);
    const periods = PERIODS.filter(([from, to]) =>
      to >= limit ||
      previous?.version !== VERSION ||
      !previous.events.some(e =>
        e.provider === "mytischtennis" &&
        e.start.slice(0, 10) >= from && e.start.slice(0, 10) <= to
      )
    );
    // Laufende Halbserie zuerst, damit eine Sperre sie nicht verdrängt
    const today = new Date().toISOString().slice(0, 10);
    periods.sort((a, b) => (a[1] < today) - (b[1] < today));
    schedule = await loadSchedule(periods);
    retryAfter = schedule.retryAfter;
  }

  // Liegt ein Termin in einem erfolgreich geladenen Zeitraum?
  const covered = e => schedule.loaded.some(
    ([from, to]) => e.start.slice(0, 10) >= from && e.start.slice(0, 10) <= to
  );

  const events = [];
  const feeds = [];
  let successfulUpdates = 0;

  for (const feed of FEEDS) {
    let list = null;
    let error = null;

    if (feed.teamId) {
      const found = schedule.events.filter(e => e.sourceId === feed.id);
      if (found.length) {
        list = [...found, ...old(feed.id).filter(e => !covered(e))];
      }
      error = schedule.error;
    } else {
      try {
        list = await loadICloud(feed);
      } catch (e) {
        error = e.message;
      }
    }

    if (list) successfulUpdates++;
    const current = list || old(feed.id);
    events.push(...current);

    feeds.push({
      id: feed.id,
      name: feed.name,
      color: feed.color,
      provider: feed.provider,
      count: current.length,
      stale: Boolean(error),
      error,
      lastSuccessAt: list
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

  await env.CALENDAR_CACHE.put(CACHE_KEY, JSON.stringify(payload));
  return payload;
}

async function safeRefresh(env) {
  const raw = await env.CALENDAR_CACHE.get(CACHE_KEY);
  const previous = raw ? JSON.parse(raw) : null;
  const empty = { updatedAt: null, events: [], feeds: [] };

  if (await env.CALENDAR_CACHE.get(LOCK_KEY)) {
    return previous || empty;
  }

  if (
    previous?.version === VERSION &&
    Date.now() - Date.parse(previous.attemptedAt) < REFRESH_INTERVAL
  ) {
    return previous;
  }

  await env.CALENDAR_CACHE.put(LOCK_KEY, "running", {
    expirationTtl: LOCK_DURATION
  });

  try {
    return await refreshCalendar(env, previous);
  } finally {
    await env.CALENDAR_CACHE.delete(LOCK_KEY);
  }
}


/* =========================================
   LIGATABELLEN – SEPARATER CACHE
   ========================================= */

const STANDINGS_CACHE_KEY = "bsc-calendar-standings-v2";
const STANDINGS_REFRESH_INTERVAL = 11 * 60 * 60 * 1000;

const STANDING_FEEDS = [
  {
    id: "herren1", name: "Herren 1", groupId: "523893",
    url: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Bezirksklasse_B_Gruppe_8/gruppe/523893/tabelle/gesamt"
  },
  {
    id: "herren2", name: "Herren 2", groupId: "524212",
    url: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Bezirksklasse_C_Gruppe_8/gruppe/524212/tabelle/gesamt"
  },
  {
    id: "herren3", name: "Herren 3", groupId: "529837",
    url: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Bezirksklasse_D_Gruppe_8/gruppe/529837/tabelle/gesamt"
  },
  {
    id: "jugend1", name: "Jugend 1", groupId: "524312",
    url: "https://www.mytischtennis.de/click-tt/ByTTV/JVR_26--27/jugend-punktspiele-vr/Jugend_19_Bezirksklasse_A_Gruppe_2_(Bayerischer_TTV_-_Oberbayern-Ost)_Vorrunde/gruppe/524312/tabelle/vr"
  },
  {
    id: "jugend2", name: "Jugend 2", groupId: "524481",
    url: "https://www.mytischtennis.de/click-tt/ByTTV/JVR_26--27/jugend-punktspiele-vr/Jugend_19_Bezirksklasse_B_Gruppe_3_(Bayerischer_TTV_-_Oberbayern-Ost)_Vorrunde/gruppe/524481/tabelle/vr"
  },
  {
    id: "jugend1-rr", name: "Jugend 1", groupId: "539272",
    url: "https://www.mytischtennis.de/click-tt/ByTTV/JRR_26--27/jugend-punktspiele-rr/Jugend_19_Bezirksklasse_A_Gruppe_2_(Bayerischer_TTV_-_Oberbayern-Ost)_R%C3%BCckrunde/gruppe/539272/tabelle/rr"
  },
  {
    id: "jugend2-rr", name: "Jugend 2", groupId: "539265",
    url: "https://www.mytischtennis.de/click-tt/ByTTV/JRR_26--27/jugend-punktspiele-rr/Jugend_19_Bezirksklasse_B_Gruppe_3_(Bayerischer_TTV_-_Oberbayern-Ost)_R%C3%BCckrunde/gruppe/539265/tabelle/rr"
  }
];

function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function cleanCell(html) {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function parseStandingTable(html) {
  const tables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)]
    .map(match => match[1]);
  let best = null;

  for (const table of tables) {
    const trs = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map(match => match[1]);
    if (trs.length < 2) continue;

    const cellRows = trs.map(tr =>
      [...tr.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
        .map(match => cleanCell(match[1]))
    ).filter(row => row.length >= 5);

    if (cellRows.length < 2) continue;
    const header = cellRows[0].map(value => value.toLocaleLowerCase("de-DE"));
    const score = header.filter(value =>
      /mannschaft|team|spiele|begegn|punkte|platz|rang|bilanz/.test(value)
    ).length;

    if (!best || score > best.score) best = { header, rows: cellRows.slice(1), score };
  }

  if (!best || !best.rows.length) {
    throw new Error("Keine lesbare Tabelle gefunden (möglicherweise Verifizierungsseite).");
  }

  const findIndex = patterns => best.header.findIndex(value =>
    patterns.some(pattern => pattern.test(value))
  );
  const indexes = {
    rank: findIndex([/platz/, /rang/]),
    team: findIndex([/mannschaft/, /^team$/]),
    played: findIndex([/begegn/, /^sp(?:iele)?$/]),
    wins: findIndex([/siege/, /^s$/]),
    draws: findIndex([/unentschieden/, /^u$/]),
    losses: findIndex([/niederlagen/, /^n$/]),
    matches: findIndex([/spielverhältnis/, /spiele.*\+/, /bilanz/]),
    points: findIndex([/punkte/])
  };

  const get = (row, key, fallback) => {
    const index = indexes[key] >= 0 ? indexes[key] : fallback;
    return index >= 0 && index < row.length ? row[index] : "";
  };

  const rows = best.rows.map((row, i) => {
    const team = get(row, "team", 1);
    if (!team) return null;

    return {
      rank: get(row, "rank", 0) || String(i + 1),
      team,
      played: get(row, "played", 2),
      wins: get(row, "wins", 3),
      draws: get(row, "draws", 4),
      losses: get(row, "losses", 5),
      matches: get(row, "matches", 6),
      points: get(row, "points", row.length - 1),
      isBSC: /bsc\s*surheim/i.test(team)
    };
  }).filter(Boolean);

  if (!rows.length) throw new Error("Die Tabelle enthält keine Mannschaftszeilen.");
  return rows;
}

const TEAMS_URL =
  "https://www.mytischtennis.de/click-tt/ByTTV/26--27/verein/416087/BSC_Surheim/mannschaften";

async function findStandingLinks() {
  const response = await fetch(TEAMS_URL);
  const html = await response.text();
  if (!response.ok || html.includes("<title>Verifizierung")) return [];
  return [...new Set(
    html.match(/\/click-tt\/[^"]*\/gruppe\/\d+\/tabelle\/[a-z]+/g) || []
  )];
}

function standingUrl(feed, links) {
  const path = links.find(link => link.includes(`/gruppe/${feed.groupId}/`));
  return path ? `https://www.mytischtennis.de${path}` : feed.url;
}

async function fetchStanding(feed) {
  const response = await fetch(feed.url, {
    headers: {
      "accept": "text/html,application/xhtml+xml",
      "user-agent": "Mozilla/5.0 (compatible; BSC-Surheim-Kalender/1.0)"
    },
    redirect: "follow",
    signal: AbortSignal.timeout(20000)
  });

  const html = await response.text();
  if (!response.ok || html.length < 500 || html.includes("<title>Verifizierung")) {
    throw new Error(`myTischtennis nicht erreichbar (HTTP ${response.status}, ${html.length} Zeichen)`);
  }

  return parseStandingTable(html);
}

async function refreshStandings(env, previous) {
  const teams = { ...(previous?.teams || {}) };

  const links = await findStandingLinks().catch(() => []);

  // Nacheinander, um myTischtennis zu schonen
  for (const entry of STANDING_FEEDS) {
    const feed = { ...entry, url: standingUrl(entry, links) };
    try {
      const rows = await fetchStanding(feed);
      teams[feed.id] = {
        name: feed.name,
        rows,
        updatedAt: new Date().toISOString(),
        stale: false,
        error: null,
        sourceUrl: feed.url
      };
    } catch (error) {
      const old = teams[feed.id];
      teams[feed.id] = {
        name: feed.name,
        rows: old?.rows || [],
        updatedAt: old?.updatedAt || null,
        stale: Boolean(old?.rows?.length),
        error: error.message,
        sourceUrl: feed.url
      };
    }
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    attemptedAt: new Date().toISOString(),
    teams
  };
  await env.CALENDAR_CACHE.put(STANDINGS_CACHE_KEY, JSON.stringify(payload));
  return payload;
}

// Gilt für alle Abrufe bei myTischtennis
async function isPaused(env) {
  const raw = await env.CALENDAR_CACHE.get(CACHE_KEY);
  return Boolean(raw) && JSON.parse(raw).retryAfter > Date.now();
}

async function getStandings(env, force = false) {
  const raw = await env.CALENDAR_CACHE.get(STANDINGS_CACHE_KEY);
  const previous = raw ? JSON.parse(raw) : null;

  if (
    !force &&
    previous?.attemptedAt &&
    Date.now() - Date.parse(previous.attemptedAt) < STANDINGS_REFRESH_INTERVAL
  ) return previous;

  if (await isPaused(env)) return previous || { updatedAt: null, teams: {} };

  return refreshStandings(env, previous);
}



/* =========================================
   SPIELERBILANZEN – HERREN 1–3 + JUGEND 1–2 (VORRUNDE)
   MyTischtennis Vereins-Gesamtbilanz + Mannschaftsaufstellung
   ========================================= */

const PLAYER_BALANCES_CACHE_KEY = "bsc-calendar-player-balances-v6";
const PLAYER_BALANCES_REFRESH_INTERVAL = 11 * 60 * 60 * 1000;

const PLAYER_BALANCE_FEEDS = [
  {
    id: "herren1", name: "Herren 1", rankPrefix: "1", rankLabel: "Rangfolge 2026/27",
    groupId: "523893", teamId: "3114154", teamName: "BSC_Surheim",
    sourceUrl: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Erwachsene_Bezirksklasse_B_Gruppe_8_%28Bayerischer_TTV_-_Oberbayern-Ost%29/gruppe/523893/mannschaft/3114154/BSC_Surheim/spielerbilanzen/gesamt"
  },
  {
    id: "herren2", name: "Herren 2", rankPrefix: "2", rankLabel: "Rangfolge 2026/27",
    groupId: "524212", teamId: "3117444", teamName: "BSC_Surheim_II",
    sourceUrl: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Erwachsene_Bezirksklasse_D_Gruppe_8_%28Bayerischer_TTV_-_Oberbayern-Ost%29/gruppe/524212/mannschaft/3117444/BSC_Surheim_II/spielerbilanzen/gesamt"
  },
  {
    id: "herren3", name: "Herren 3", rankPrefix: "3", rankLabel: "Rangfolge 2026/27",
    groupId: "529837", teamId: "3149543", teamName: "BSC_Surheim_III",
    sourceUrl: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Erwachsene_Bezirksklasse_E_Gruppe_2_%28Bayerischer_TTV_-_Oberbayern-Ost%29/gruppe/529837/mannschaft/3149543/BSC_Surheim_III/spielerbilanzen/gesamt"
  },
  {
    id: "jugend1", name: "Jugend 1", rankPrefix: "1", rankLabel: "Vorrunde 2026/27",
    groupId: "524312", teamId: "3119831", teamName: "BSC_Surheim",
    sourceUrl: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Jugend_19_Bezirksklasse_A_Gruppe_2_%28Bayerischer_TTV_-_Oberbayern-Ost%29_Vorrunde/gruppe/524312/mannschaft/3119831/BSC_Surheim/spielerbilanzen/gesamt"
  },
  {
    id: "jugend2", name: "Jugend 2", rankPrefix: "2", rankLabel: "Vorrunde 2026/27",
    groupId: "524481", teamId: "3163485", teamName: "BSC_Surheim_II",
    sourceUrl: "https://www.mytischtennis.de/click-tt/ByTTV/26--27/ligen/Jugend_19_Bezirksklasse_B_Gruppe_3_%28Bayerischer_TTV_-_Oberbayern-Ost%29_Vorrunde/gruppe/524481/mannschaft/3163485/BSC_Surheim_II/spielerbilanzen/gesamt"
  }
].flatMap(feed => feed.id.startsWith("jugend")
  ? [
      { ...feed, filter: "vr", rankLabel: "Vorrunde 2026/27" },
      { ...feed, filter: "rr", id: `${feed.id}-rr`, rankLabel: "Rückrunde 2026/27" }
    ]
  : [feed]);

function formatPlayerRank(feed, player) {
  const sourceRank = player?.player_rank;
  const raw = String(sourceRank ?? "").trim();
  const match = raw.match(/^(\d+(?:\.\d+)?)(.*)$/);
  if (!match) return `${feed.rankPrefix}.–`;
  // Falls die Aufstellungs-API bereits eine vollständige Rangnummer liefert,
  // nicht nochmals das Mannschaftspräfix davor setzen.
  const rankBase = match[1].includes(".") ? match[1] : `${feed.rankPrefix}.${match[1]}`;
  // Die Kennzeichnung (VR) aus der Gesamtbilanz bleibt sichtbar, auch wenn
  // die Aufstellungs-API nur die numerische Rangposition liefert.
  const suffix = String(sourceRank || "").match(/\(VR\)/i)?.[0] || match[2].trim();
  return `${rankBase}${suffix ? ` ${suffix}` : ""}`;
}

async function fetchMyttJson(url) {
  const response = await fetch(url, {
    headers: {
      "accept": "application/json, text/plain, */*",
      "user-agent": "Mozilla/5.0 (compatible; BSC-Surheim-Kalender/1.0)"
    },
    redirect: "follow",
    signal: AbortSignal.timeout(20000)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`MyTischtennis API HTTP ${response.status}`);
  let payload;
  try { payload = JSON.parse(text); }
  catch { throw new Error("MyTischtennis lieferte keine gültigen JSON-Daten."); }
  if (payload?.error) throw new Error(String(payload.error));
  return payload;
}

// Doppel: alle Felder mit "double" in der Bilanz der Mannschaft
function parseDoubles(teamSheet) {
  const list = Object.entries(teamSheet)
    .filter(([key, value]) => /double/i.test(key) && Array.isArray(value))
    .flatMap(([, value]) => value);

  const collect = (node, pattern, out = []) => {
    for (const [key, value] of Object.entries(node || {})) {
      if (value && typeof value === "object") collect(value, pattern, out);
      else if (pattern.test(key) && value) out.push(String(value));
    }
    return out;
  };

  const doubles = list.map(entry => {
    const first = collect(entry, /first_?name/i);
    const last = collect(entry, /last_?name/i);
    const won = entry?.points_won;
    const lost = entry?.points_lost;
    return {
      names: last.map((name, i) => `${first[i] || ""} ${name}`.trim()).join(" / "),
      balance: won != null && lost != null ? `${won}:${lost}` : null
    };
  }).filter(double => double.names);

  return {
    doubles,
    // Hilfe zur Fehlersuche, falls keine Doppel erkannt werden
    doubleDebug: doubles.length
      ? null
      : { felder: Object.keys(teamSheet), beispiel: list[0] || null }
  };
}

async function fetchPlayerBalanceFeed(feed, requests) {
  // Die Vereins-Gesamtbilanz enthält die bestätigten Werte direkt unter
  // data.teams[].team_balancesheet[].single_player_statistics.
  // Anders als zunächst angenommen gibt es hier kein team_balances-Feld.
  const clubBalanceUrl = new URL(
    "https://www.mytischtennis.de/click-tt/ByTTV/26--27/verein/416087/BSC_Surheim/bilanzen/gesamt"
  );
  clubBalanceUrl.pathname = clubBalanceUrl.pathname.replace(
    /gesamt$/, feed.filter || "gesamt"
  );
  clubBalanceUrl.searchParams.set(
    "_data",
    "routes/click-tt+/$association+/$season+/verein.$clubid.$clubname+/bilanzen.$filter"
  );

  // Gleiche Seite pro Durchlauf nur einmal abrufen
  const key = clubBalanceUrl.toString();
  if (!requests.has(key)) requests.set(key, fetchMyttJson(clubBalanceUrl));
  const payload = await requests.get(key);
  const clubTeams = Array.isArray(payload?.data?.teams)
    ? payload.data.teams
    : [];

  const teamSheets = clubTeams.flatMap(clubTeam =>
    Array.isArray(clubTeam?.team_balancesheet)
      ? clubTeam.team_balancesheet
      : []
  );
  const teamSheet = teamSheets.find(sheet =>
    String(sheet?.team_id) === String(feed.teamId)
  );
  const singleStats = Array.isArray(teamSheet?.single_player_statistics)
    ? teamSheet.single_player_statistics
    : [];

  if (!clubTeams.length) {
    throw new Error("Die Vereins-Gesamtbilanz enthält keine Mannschaftsdaten (data.teams). Antwortstruktur unerwartet.");
  }
  if (!teamSheet) {
    const foundIds = teamSheets.map(sheet => String(sheet?.team_id || "?")).join(", ");
    throw new Error(`Mannschaft ${feed.teamId} wurde in der Vereins-Gesamtbilanz nicht gefunden. Gelieferte Team-IDs: ${foundIds || "keine"}.`);
  }
  if (!singleStats.length) {
    throw new Error(`Für ${feed.name} sind keine Einzelspielerwerte (single_player_statistics) enthalten.`);
  }

  // Bei Herren 2 können auch Spieler aus einer höheren Mannschaft auftauchen,
  // die dort ausgeholfen haben. Für das Profil nur Spieler dieser Mannschaft.
  const players = singleStats
    .filter(player => String(player?.team_number) === String(feed.rankPrefix))
    .map(player => {
      const rank = formatPlayerRank(feed, player);
      const wins = player?.points_won;
      const losses = player?.points_lost;
      const appearances = player?.meeting_count;
      const hasBalance = wins !== undefined && wins !== null && losses !== undefined && losses !== null;
      return {
        rank,
        name: `${player?.player_firstname || ""} ${player?.player_lastname || ""}`.trim(),
        appearances: appearances === undefined || appearances === null ? null : Number(appearances),
        balance: hasBalance ? `${wins}:${losses}` : null
      };
    })
    .filter(player => player.name)
    .sort((a, b) => {
      const ar = Number(a.rank.match(/^\d+\.(\d+)/)?.[1]);
      const br = Number(b.rank.match(/^\d+\.(\d+)/)?.[1]);
      return (Number.isFinite(ar) ? ar : 999) - (Number.isFinite(br) ? br : 999);
    });

  if (!players.length) {
    throw new Error(`Für ${feed.name} wurden keine Spieler mit Mannschaftsnummer ${feed.rankPrefix} gefunden.`);
  }

  return {
    name: feed.name,
    rankLabel: feed.rankLabel,
    players,
    // Für die Statistik: alle Einsätze, auch von Ersatzspielern
    allPlayers: singleStats.map(player => ({
      name: `${player?.player_firstname || ""} ${player?.player_lastname || ""}`.trim(),
      appearances: Number(player?.meeting_count) || 0,
      balance: `${Number(player?.points_won) || 0}:${Number(player?.points_lost) || 0}`
    })).filter(player => player.name),
    ...parseDoubles(teamSheet),
    updatedAt: new Date().toISOString(),
    stale: false,
    error: null,
    sourceUrl: feed.sourceUrl
  };
}

async function refreshPlayerBalances(env, previous) {
  const teams = { ...(previous?.teams || {}) };
  const requests = new Map();
  for (const feed of PLAYER_BALANCE_FEEDS) {
    try {
      teams[feed.id] = await fetchPlayerBalanceFeed(feed, requests);
    } catch (error) {
      const old = teams[feed.id];
      teams[feed.id] = {
        name: feed.name,
        players: old?.players || [],
        doubles: old?.doubles || [],
        updatedAt: old?.updatedAt || null,
        stale: Boolean(old?.players?.length),
        error: error.message,
        sourceUrl: feed.sourceUrl
      };
    }
  }
  const payload = {
    updatedAt: new Date().toISOString(),
    attemptedAt: new Date().toISOString(),
    teams
  };
  await env.CALENDAR_CACHE.put(PLAYER_BALANCES_CACHE_KEY, JSON.stringify(payload));
  return payload;
}

async function getPlayerBalances(env, force = false) {
  const raw = await env.CALENDAR_CACHE.get(PLAYER_BALANCES_CACHE_KEY);
  const previous = raw ? JSON.parse(raw) : null;
  if (!force && previous?.attemptedAt && Date.now() - Date.parse(previous.attemptedAt) < PLAYER_BALANCES_REFRESH_INTERVAL) {
    return previous;
  }
  if (await isPaused(env)) return previous || { updatedAt: null, teams: {} };
  return refreshPlayerBalances(env, previous);
}

/* =========================================
   CLOUDFLARE WORKER
   ========================================= */

/* =========================================
   EINZELTERMIN FÜR DEN HANDY-KALENDER
   ========================================= */

async function eventDownload(env, id) {
  const raw = await env.CALENDAR_CACHE.get(CACHE_KEY);
  const data = await withSchedule(env, raw ? JSON.parse(raw) : { events: [] });
  const event = data.events.find(e => e.id === id);

  if (!event) return new Response("Termin nicht gefunden", { status: 404 });

  const text = value => String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/([;,])/g, "\\$1")
    .replace(/\r?\n/g, "\\n");
  const stamp = value =>
    new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = value => value.replace(/-/g, "");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//BSC Surheim Tischtennis//Kalender//DE",
    "BEGIN:VEVENT",
    `UID:${text(event.id)}@bsc-surheim-tt`,
    `DTSTAMP:${stamp(Date.now())}`,
    event.allDay
      ? `DTSTART;VALUE=DATE:${day(event.start)}`
      : `DTSTART:${stamp(event.start)}`,
    event.end
      ? (event.allDay
          ? `DTEND;VALUE=DATE:${day(event.end)}`
          : `DTEND:${stamp(event.end)}`)
      : null,
    `SUMMARY:${text(`🏓 ${event.source}: ${event.title}`)}`,
    event.location ? `LOCATION:${text(event.location)}` : null,
    "END:VEVENT",
    "END:VCALENDAR"
  ].filter(Boolean);

  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="spiel.ics"',
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/feeds") {
      return json(
        FEEDS.map(({ id, name, color, provider }) =>
          ({ id, name, color, provider })
        )
      );
    }

    if (url.pathname === "/api/standings") {
      const data = await getStandings(env);
      return json(data);
    }

    if (url.pathname === "/api/player-balances") {
      const data = await getPlayerBalances(env);
      return json(data);
    }

    if (url.pathname === "/api/ics") {
      return eventDownload(env, url.searchParams.get("id"));
    }

    if (url.pathname === "/api/events") {
      const raw = await env.CALENDAR_CACHE.get(CACHE_KEY);
      const cached = raw ? JSON.parse(raw) : null;

      // Nach dem Umbau oder bei leerem Speicher sofort neu laden
      const data = cached?.version === VERSION ? cached : await safeRefresh(env);
      return json(await withSchedule(env, data));
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },

  async scheduled(controller, env, ctx) {
    // Cron läuft in UTC: nur 10:00 und 22:00 Uhr deutscher Zeit ausführen
    const [hour, minute] = new Intl.DateTimeFormat("de-DE", {
      hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin"
    }).format(controller.scheduledTime).split(":").map(Number);
    if (!((hour === 10 || hour === 22) && minute === 0)) return;

    ctx.waitUntil(safeRefresh(env));
  }
};
