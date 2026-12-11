/**
 * Where a movie or show can be watched in one country: the streaming, rental and purchase services,
 * from TMDB's watch providers (data by JustWatch, which the app must credit wherever it shows it).
 *
 * POST { kind: 'movie' | 'tv', id: number, country: 'FR' } with the app's publishable key.
 * Returns { country, link, stream, free, ads, rent, buy }, each a list of { id, name, logo_path }.
 * `link` is TMDB's "where to watch" page for that country, or null when TMDB has nothing for it.
 * POST { list: 'countries' } returns { countries: [{ code, name }] }, every country JustWatch covers.
 *
 * The app never holds a TMDB key: this function reads TMDB_API_KEY (a v3 key or a v4 read token)
 * from the project's Edge Function secrets.
 */
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

type Provider = { provider_id: number; provider_name: string; logo_path: string | null; display_priority: number };
type CountryOffers = {
  link?: string;
  flatrate?: Provider[];
  free?: Provider[];
  ads?: Provider[];
  rent?: Provider[];
  buy?: Provider[];
};

const TMDB_KEY = Deno.env.get("TMDB_API_KEY") ?? "";

function services(list: Provider[] | undefined) {
  return (list ?? [])
    .toSorted((a, b) => a.display_priority - b.display_priority)
    .map((p) => ({ id: p.provider_id, name: p.provider_name, logo_path: p.logo_path }));
}

function tmdb(path: string, params: Record<string, string> = {}) {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers: Record<string, string> = { Accept: "application/json" };
  // A v4 read token is a long JWT; a v3 key is 32 characters.
  if (TMDB_KEY.length > 40) headers.Authorization = `Bearer ${TMDB_KEY}`;
  else url.searchParams.set("api_key", TMDB_KEY);
  return fetch(url, { headers });
}

/** Every country JustWatch has data for, by English name: the choices in the app's Settings. */
async function countries() {
  const res = await tmdb("/watch/providers/regions", { language: "en-US" });
  if (!res.ok) return fail(502, `TMDB answered ${res.status}.`);
  const list = ((await res.json()).results ?? []) as { iso_3166_1: string; english_name: string }[];
  return Response.json(
    { countries: list.map((c) => ({ code: c.iso_3166_1, name: c.english_name })).toSorted((a, b) => a.name.localeCompare(b.name)) },
    { headers: { "Cache-Control": "public, max-age=86400" } },
  );
}

function fail(status: number, error: string) {
  return Response.json({ error }, { status });
}

export default {
  fetch: withSupabase({ auth: "publishable" }, async (req) => {
    if (req.method !== "POST") return fail(405, "Use POST.");
    if (!TMDB_KEY) return fail(500, "TMDB_API_KEY is not set for this function.");

    const body = await req.json().catch(() => null);
    if (body?.list === "countries") return countries();
    const kind = body?.kind;
    const id = Number(body?.id);
    const country = typeof body?.country === "string" ? body.country.toUpperCase() : "";
    if ((kind !== "movie" && kind !== "tv") || !Number.isInteger(id) || id <= 0 || !/^[A-Z]{2}$/.test(country)) {
      return fail(400, "Send kind ('movie' or 'tv'), a TMDB id and a two-letter country code.");
    }

    const res = await tmdb(`/${kind}/${id}/watch/providers`);
    if (res.status === 404) return fail(404, "TMDB has no such title.");
    if (!res.ok) return fail(502, `TMDB answered ${res.status}.`);

    const offers: CountryOffers = (await res.json()).results?.[country] ?? {};
    return Response.json(
      {
        country,
        link: offers.link ?? null,
        stream: services(offers.flatrate),
        free: services(offers.free),
        ads: services(offers.ads),
        rent: services(offers.rent),
        buy: services(offers.buy),
      },
      // Catalogues change daily at most: let any cache in between keep an answer for a few hours.
      { headers: { "Cache-Control": "public, max-age=21600" } },
    );
  }),
};
