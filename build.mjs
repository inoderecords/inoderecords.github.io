import { existsSync } from "node:fs";

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";

import { createHash } from "node:crypto";

import { dirname, join } from "node:path";

import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

const esc = s => String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
}[c]));

const peso = n => "₱" + n.toLocaleString("en-US");

const two = n => String(n).padStart(2, "0");

const ORDER = {
    endpoint: "8370b688e15b57aa52ccbeb88141ae9f",
    site: "https://inoderecords.com",
    inbox: [ "orders", "inoderecords.com" ],
    gcash: {
        number: "",
        name: ""
    },
    claim: {
        url: "https://dgfixbtziedvqzucxats.supabase.co",
        key: "sb_publishable_8c9aLOABXdfqwjv6c9bLAg_44bw0qZ2"
    }
};

const wordmark = `<span aria-hidden="true">IN<svg class="bar__o" viewBox="0 0 10 10">` + `<circle cx="5" cy="5" r="4.1" fill="none" stroke-width="1.2"/>` + `<circle class="bar__o-dot" cx="5" cy="5" r="1.6"/>` + `</svg>DERECORDS</span>`;

const publicFields = [ "id", "artist", "album", "variant", "format", "qty", "price", "hook", "barcode", "preorder", "closes" ];

function checkRecord(r) {
    for (const k of Object.keys(r)) {
        if (k.startsWith("_")) continue;
        if (!publicFields.includes(k)) throw new Error(`${r.id}: unknown field "${k}"`);
    }
    for (const k of [ "id", "artist", "album", "format", "qty", "price" ]) {
        if (r[k] === undefined || r[k] === "") throw new Error(`${r.id}: missing "${k}"`);
    }
    if (!Number.isInteger(r.price) || r.price <= 0) {
        throw new Error(`${r.id}: price must be a positive integer`);
    }
    if (r.barcode !== undefined && !/^\d{8,14}$/.test(r.barcode)) {
        throw new Error(`${r.id}: barcode must be 8 to 14 digits`);
    }
    if (r.preorder !== undefined && !(typeof r.preorder === "string" && r.preorder.length > 0 && r.preorder.length <= 40)) {
        throw new Error(`${r.id}: preorder must be a short arrival line`);
    }
    if (r.closes !== undefined && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?\+08:00)?$/.test(r.closes)) {
        throw new Error(`${r.id}: closes must be YYYY-MM-DD or YYYY-MM-DDTHH:MM+08:00`);
    }
}

const isCd = r => /CD$/.test(r.format);

const closesAt = r => r.closes ? Date.parse(r.closes.length > 10 ? r.closes : `${r.closes}T23:59:59+08:00`) : Infinity;

function variantOf(r) {
    if (isCd(r)) return 4;
    const v = (r.variant || "").toLowerCase();
    if (v.includes("splatter") || v.includes("marble") || v.includes("swirl")) return 2;
    if (v.includes("clear") || v.includes("transparent")) return 3;
    if (v.includes("white") || v.includes("bone") || v.includes("cream")) return 1;
    return 0;
}

async function discs() {
    let ledger;
    try {
        ledger = JSON.parse(await readFile(join(HERE, "art", "discs.json"), "utf8"));
    } catch {
        return new Map;
    }
    const byId = new Map;
    for (const [id, entry] of Object.entries(ledger)) {
        if (entry?.discs?.length) {
            byId.set(id, {
                files: entry.discs,
                open: typeof entry.open === "number" ? entry.open : 0,
                mock: entry.source === "composite"
            });
        }
    }
    return byId;
}

async function artwork() {
    let manifest;
    try {
        manifest = JSON.parse(await readFile(join(HERE, "art", "manifest.json"), "utf8"));
    } catch {
        return new Map;
    }
    const byId = new Map;
    for (const [slug, entry] of Object.entries(manifest)) {
        for (const id of entry.ids || []) byId.set(id, `art/${slug}.jpg`);
    }
    return byId;
}

async function stamped(file) {
    try {
        const buf = await readFile(join(HERE, file));
        return `${file}?v=${createHash("sha256").update(buf).digest("hex").slice(0, 8)}`;
    } catch {
        return file;
    }
}

const titleOf = r => `${r.artist} · ${r.album}` + (r.variant && r.variant !== r.format ? ` · ${r.variant}` : "") + ` · ${r.format}`;

const detailOf = r => r.format + (r.variant && r.variant !== r.format ? ` · ${r.variant}` : "") + (r.preorder ? ` · Pre-order, ${r.preorder.charAt(0).toLowerCase()}${r.preorder.slice(1)}` : "");

const nameOf = r => `${r.artist} · ${r.album} · ` + (r.variant && r.variant !== r.format ? `${r.variant} ` : "") + r.format;

const slugOf = r => [ r.artist, r.album, r.variant && r.variant !== r.format ? r.variant : "", r.format ].join(" ").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const pathOf = r => `r/${slugOf(r)}/`;

const urlOf = r => `${ORDER.site}/${pathOf(r)}`;

const ld = o => JSON.stringify(o).replace(/</g, "\\u003c");

async function freeCounts() {
    try {
        const res = await fetch(`${ORDER.claim.url}/rest/v1/shop_availability?select=record,free`, {
            headers: { apikey: ORDER.claim.key },
            signal: AbortSignal.timeout(8000)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return new Map((await res.json()).map(x => [ x.record, Number(x.free) ]));
    } catch (e) {
        console.log(`availability  offline (${e.message}): record pages use stock.json qty`);
        return null;
    }
}

function blurbOf(r, free) {
    if (r.preorder) return `${nameOf(r)}. Pre-order, ${peso(r.price)}, brand new and sealed. ${r.preorder}. Ships nationwide via J&T from Quezon City.`;
    if (free <= 0) return `${nameOf(r)}. Sold out for now. Message us and we’ll try to find you another copy.`;
    return `${nameOf(r)}. Brand new and sealed, ${peso(r.price)}, in the Philippines now. Ships nationwide via J&T from Quezon City.`;
}

function productLd(r, art, free) {
    const a = art.get(r.id);
    const o = {
        "@context": "https://schema.org",
        "@type": "Product",
        name: nameOf(r),
        sku: r.id,
        description: r.hook || blurbOf(r, free),
        brand: { "@type": "Brand", name: r.artist },
        offers: {
            "@type": "Offer",
            url: urlOf(r),
            priceCurrency: "PHP",
            price: String(r.price),
            availability: `https://schema.org/${r.preorder ? "PreOrder" : free > 0 ? "InStock" : "SoldOut"}`,
            itemCondition: "https://schema.org/NewCondition",
            seller: { "@type": "Organization", name: "INODERECORDS", url: `${ORDER.site}/` }
        }
    };
    if (a) o.image = [ `${ORDER.site}/${a}` ];
    if (r.barcode) o.gtin = r.barcode;
    return ld(o);
}

function shopLd(stock) {
    return ld({
        "@context": "https://schema.org",
        "@graph": [
            { "@type": "Organization", "@id": `${ORDER.site}/#org`, name: "INODERECORDS", url: `${ORDER.site}/`, sameAs: [ stock.contact.page ] },
            { "@type": "WebSite", name: "INODERECORDS", url: `${ORDER.site}/`, publisher: { "@id": `${ORDER.site}/#org` } },
            { "@type": "ItemList", itemListElement: stock.records.map((r, i) => ({ "@type": "ListItem", position: i + 1, url: urlOf(r), name: nameOf(r) })) }
        ]
    });
}

function recordHead(r, art, v, free) {
    const a = art.get(r.id);
    const d = blurbOf(r, free);
    const img = a ? `${ORDER.site}/${a}` : `${ORDER.site}/${v.og}`;
    return `<base href="/">
<title>${esc(nameOf(r))} · INODERECORDS</title>
<meta name="description" content="${esc(d)}">

<link rel="canonical" href="${urlOf(r)}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="INODERECORDS">
<meta property="og:url" content="${urlOf(r)}">
<meta property="og:locale" content="en_PH">
<meta property="og:title" content="${esc(nameOf(r))}">
<meta property="og:description" content="${esc(d)}">
<meta property="og:image" content="${img}">
<meta property="og:image:secure_url" content="${img}">
${a ? `<meta property="og:image:width" content="640">
<meta property="og:image:height" content="640">
<meta property="og:image:alt" content="${esc(r.artist)}, ${esc(r.album)}">
` : ""}<meta property="product:price:amount" content="${r.price}">
<meta property="product:price:currency" content="PHP">
<meta property="product:availability" content="${r.preorder ? "preorder" : free > 0 ? "in stock" : "out of stock"}">
<meta property="product:condition" content="new">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(nameOf(r))}">
<meta name="twitter:description" content="${esc(d)}">
<meta name="twitter:image" content="${img}">
<script type="application/ld+json">${productLd(r, art, free)}<\/script>`;
}

const feeText = d => d.dm ? "Message us" : d.fee === 0 ? "Free" : peso(d.fee);

function checkDelivery(list) {
    if (!Array.isArray(list) || !list.length) throw new Error("stock.json: delivery options missing");
    const seen = new Set;
    for (const d of list) {
        if (!/^[a-z0-9-]{1,20}$/.test(d.id || "") || seen.has(d.id)) throw new Error(`delivery: bad or repeated id "${d.id}"`);
        seen.add(d.id);
        if (!d.label) throw new Error(`delivery ${d.id}: needs "label"`);
        if (d.dm) {
            if (!d.note) throw new Error(`delivery ${d.id}: a Facebook-only option needs a "note"`);
            continue;
        }
        if (!d.next) throw new Error(`delivery ${d.id}: needs "next"`);
        if (!(Number.isInteger(d.fee) && d.fee >= 0)) throw new Error(`delivery ${d.id}: fee must be a whole number`);
    }
    if (!list.some(d => !d.dm)) throw new Error("delivery: at least one option must be orderable on the site");
}

function buyBlock(r, contact) {
    const amt = `<span class="rec__amt">${peso(r.price)}</span>` + (r.qty > 1 ? '<span class="rec__each">each</span>' : "");
    if (!ORDER.endpoint) {
        return `<p class="rec__buy">\n              ${amt}\n              <a class="btn btn--buy" href="${esc(contact.page)}"\n                 aria-label="Message to buy ${esc(r.artist)}, ${esc(r.album)}">MESSAGE TO BUY</a>\n            </p>`;
    }
    const title = titleOf(r);
    const reply = `We received your order: ${title}, ${peso(r.price)}. ` + "We’ll hold your record for 24 hours while you pay. " + `To pay, open ${ORDER.site}/ordered.html in the browser you ordered from ` + "and scan the QR with GCash, Maya or any bank app. " + "Then send your payment screenshot to the shop email shown on that page. " + "Your total is the record plus the delivery fee you chose. We email you the delivery details. INODERECORDS · Quezon City";
    const options = stock.delivery.filter(d => !d.dm).map(d => `<option>${esc(d.label)} · ${esc(feeText(d))}</option>`).join("");
    return `<div class="rec__buy">\n              ${amt}\n              <details class="order">\n                <summary class="btn btn--buy"\n                         aria-label="Buy ${esc(r.artist)}, ${esc(r.album)}">BUY</summary>\n                <form class="order__form" method="POST"\n                      action="https://formsubmit.co/${esc(ORDER.endpoint)}">\n                  <input type="hidden" name="_subject" value="Order · ${esc(title)} · ${peso(r.price)}">\n                  <input type="hidden" name="_template" value="table">\n                  <input type="hidden" name="_next" value="${esc(ORDER.site)}/ordered.html">\n                  <input type="hidden" name="_autoresponse" value="${esc(reply)}">\n                  <input type="text" name="_honey" class="order__hp" tabindex="-1" autocomplete="off">\n                  <input type="hidden" name="record" value="${esc(title)}">\n                  <input type="hidden" name="price" value="${peso(r.price)}">\n                  <input type="hidden" name="order" value="">\n                  <label class="order__label" for="em-${esc(r.id)}">Email</label>\n                  <input class="order__email" id="em-${esc(r.id)}" type="email" name="email"\n                         required maxlength="254" autocomplete="email" placeholder="you@gmail.com">\n                  <label class="order__label" for="nm-${esc(r.id)}">Name</label>\n                  <input class="order__email" id="nm-${esc(r.id)}" type="text" name="name"\n                         required maxlength="120" autocomplete="name" placeholder="Juan Dela Cruz">\n                  <label class="order__label" for="ph-${esc(r.id)}">Mobile number</label>\n                  <input class="order__email" id="ph-${esc(r.id)}" type="tel" name="phone"\n                         required inputmode="tel" autocomplete="tel" maxlength="20"\n                         pattern="(\\+?63|0)?[ \\-]?9[0-9]{2}[ \\-]?[0-9]{3}[ \\-]?[0-9]{4}"\n                         title="A PH mobile number, like 0917 123 4567" placeholder="0917 123 4567">\n                  <label class="order__label" for="dl-${esc(r.id)}">Delivery</label>\n                  <select class="order__email" id="dl-${esc(r.id)}" name="delivery" required><option value="" disabled selected hidden>Choose one</option>${options}</select>\n                  <p class="order__fine">Prefer a meetup or same-day Lalamove? Just <a href="${esc(contact.page)}">message us</a> and we’ll sort it out.</p>\n                  <label class="order__label" for="ad-${esc(r.id)}">Delivery address</label>\n                  <textarea class="order__email order__area" id="ad-${esc(r.id)}" name="address"\n                            required maxlength="500" autocomplete="street-address" rows="3"\n                            placeholder="Street, barangay, city"></textarea>\n                  <button class="btn btn--buy order__send" type="submit">Place order</button>\n                  <p class="order__fine">We’ll hold your record for 24 hours while you pay.</p>\n                </form>\n              </details>\n            </div>`;
}

function card(r, contact, i, all, art, disc, o = {}) {
    const a = art.get(r.id);
    const d = disc.get(r.id);
    const h = o.h || "h2";
    const still = a ? `<img class="rec__still" src="${a}" alt="${esc(r.artist)}, ${esc(r.album)}"` + ` width="640" height="640" decoding="async">` : "";
    const stillHtml = still ? `            ${o.href ? `<a class="rec__link" href="${o.href}" aria-label="${esc(nameOf(r))}">${still}</a>` : still}\n` : "";
    const idx = `${two(i + 1)} / ${two(all.length)}`;
    const prov = isCd(r) ? [ "CD · SEALED CASE", "DISC NOT PICTURED" ] : d ? (d.mock ? [ "PRESSING MOCKUP", "YOURS ARRIVES SEALED" ] : [ "PHOTO OF THIS PRESSING", "YOURS ARRIVES SEALED" ]) : [ "DISC NOT PICTURED", "REAL PHOTOS ON REQUEST" ];
    return `          <li class="rec" id="${esc(r.id)}" data-variant="${variantOf(r)}"\n              data-title="${esc(titleOf(r))}" data-price="${r.price}" data-qty="${r.qty}"\n              data-artist="${esc(r.artist)}" data-album="${esc(r.album)}" data-detail="${esc(detailOf(r))}"\n              data-prov1="${esc(prov[0])}" data-prov2="${esc(prov[1])}"${r.closes ? ` data-closes="${esc(r.closes)}"` : ""}\n              ${d ? `data-discs="${d.files.join(",")}" data-open="${d.open}"` : ""}${a ? ` data-art="${a}"` : ""}>\n${stillHtml}            <p class="rec__idx" aria-hidden="true">${idx}</p>\n            <p class="rec__tags">\n              <span class="tag">${esc(r.format)}</span>\n              <span class="tag">SEALED</span>\n              <span class="tag tag--on">${r.preorder ? "PRE-ORDER" : r.qty > 1 ? `${r.qty} AVAILABLE` : "ONLY 1"}</span>\n${r.preorder ? `              <span class="tag">${esc(r.preorder)}</span>\n` : ""}            </p>\n            <${h} class="rec__artist">${esc(r.artist)}</${h}>\n            <p class="rec__album">${esc(r.album)}</p>\n            ${r.variant && r.variant !== r.format ? `<p class="rec__variant">${esc(r.variant)}</p>` : ""}\n            ${r.hook ? `<p class="rec__hook">${esc(r.hook)}</p>` : ""}\n            ${buyBlock(r, contact)}\n          </li>`;
}

function page(stock, art, disc, v, o = {}) {
    const contact = stock.contact;
    stock.records.forEach(checkRecord);
    const one = o.record || null;
    const records = one ? [ one ] : stock.records;
    checkDelivery(stock.delivery);
    const deliveryJson = JSON.stringify(stock.delivery.map(d => ({
        id: d.id,
        label: d.label,
        dm: !!d.dm,
        fee: d.dm ? null : d.fee,
        note: d.note || "",
        next: d.next || ""
    }))).replace(/</g, "\\u003c");
    const n = records.filter(r => !r.preorder).reduce((a, r) => a + r.qty, 0);
    const pre = records.filter(r => r.preorder).length;
    const artists = records.map(r => r.artist).filter((v, i, a) => a.indexOf(v) === i);
    const desc = `${n} brand new sealed records, in the Philippines now, shipping from Quezon City${pre ? `, plus ${pre} on pre-order` : ""}. ${artists.join(", ")}.`;
    const how = ORDER.endpoint ? [ "Order with your email", "Pay via GCash", "Reply with the screenshot, we ship" ] : [ "Message us on Facebook", "We send real photos of the actual copy", "Pay and we ship" ];
    const catsOf = r => [ r.preorder ? "pre" : "stock", isCd(r) ? "cd" : "vinyl" ];
    const fold = t => String(t).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    const tally = k => records.filter(r => catsOf(r).includes(k)).length;
    const CATS = [ [ "", "All", records.length ], [ "stock", "In stock", tally("stock") ], [ "pre", "Pre-order", tally("pre") ], [ "vinyl", "Vinyl", tally("vinyl") ], [ "cd", "CD", tally("cd") ] ].filter(c => c[2] > 0);
    const catBtns = CATS.map(([k, label, n]) => `<button type="button" data-cat="${k}" aria-pressed="${k ? "false" : "true"}">${esc(label)}<i>${n}</i></button>`).join("");
    let grp = -1;
    const dots = records.map((r, i) => {
        const head = i === 0 || records[i - 1].artist !== r.artist;
        if (head) grp++;
        return (head ? `          <li class="crate__grp" data-g="${grp}" aria-hidden="true">${esc(r.artist)}</li>\n` : "") + `          <li data-i="${i}" data-g="${grp}" data-cat="${catsOf(r).join(" ")}" data-q="${esc(fold([ r.artist, r.album, r.variant || "", r.format, r.preorder ? "pre-order preorder" : "in stock" ].join(" ")))}">` + `<button type="button" data-go="${i}" aria-label="${esc(r.artist)}, ${esc(r.album)}, ${esc(r.format)}, ${peso(r.price)}">` + `<span class="crate__ix">${two(i + 1)}</span>` + `<span class="crate__who">${esc(r.album)} <span class="crate__fmt">${esc(r.format.replace(/^12-inch /i, ""))}</span></span>` + `<span class="crate__lead"></span>` + `<span class="crate__px">${peso(r.price)}</span>` + `</button></li>`;
    }).join("\n");
    return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="theme-color" content="#0a0a0a">\n${one ? recordHead(one, art, v, o.free) : `<title>INODERECORDS · sealed vinyl records, Quezon City</title>\n<meta name="description" content="${esc(desc)}">\n\n<link rel="canonical" href="${ORDER.site}/">\n<meta property="og:type" content="website">\n<meta property="og:site_name" content="INODERECORDS">\n<meta property="og:url" content="${ORDER.site}/">\n<meta property="og:locale" content="en_PH">\n<meta property="og:title" content="INODERECORDS · ${n} sealed records in stock">\n<meta property="og:description" content="${esc(desc)}">\n<meta property="og:image" content="${ORDER.site}/${v.og}">\n<meta property="og:image:secure_url" content="${ORDER.site}/${v.og}">\n<meta property="og:image:type" content="image/png">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:alt" content="The INODERECORDS mark, a dithered record">\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:title" content="INODERECORDS · ${n} sealed records in stock">\n<meta name="twitter:description" content="${esc(desc)}">\n<meta name="twitter:image" content="${ORDER.site}/${v.og}">\n<script type="application/ld+json">${shopLd(stock)}<\/script>`}\n\n<link rel="icon" href="brand/favicon.svg" type="image/svg+xml">\n<link rel="stylesheet" href="${v.css}">\n</head>\n<body${ORDER.claim.url ? ` data-claim-url="${esc(ORDER.claim.url)}" data-claim-key="${esc(ORDER.claim.key)}"` : ""}>\n\n<div class="scan" aria-hidden="true"></div>\n<div class="frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>\n\n<header class="bar">\n  ${one ? `<p class="bar__name"><a class="bar__home" href="./" aria-label="INODERECORDS, all records">${wordmark}</a></p>` : `<h1 class="bar__name" aria-label="INODERECORDS">${wordmark}</h1>`}\n  <a class="bar__cta" href="${esc(contact.page)}">Message us</a>\n</header>\n\n<main class="shop">\n\n  \n  <section class="crate${one ? " crate--one" : ""}" data-crate aria-roledescription="record crate">\n\n    <div class="crate__stage">\n      <canvas class="crate__canvas" aria-hidden="true"></canvas>\n    </div>\n\n    <div class="crate__deck">\n      \n      <p class="crate__prov" aria-hidden="true"><span data-prov-a></span><span data-prov-b></span></p>\n\n      <ol class="crate__list">\n${records.map((r, i) => card(r, contact, i, records, art, disc, one ? { h: "h1" } : { href: pathOf(r) })).join("\n")}\n      </ol>\n\n      \n      <nav class="crate__nav" aria-label="Records">\n${one ? `        <a class="crate__all" href="./"><span aria-hidden="true">&#8592;</span> All records</a>` : `        <button class="crate__arrow" type="button" data-step="-1">\n          <span aria-hidden="true">&#8592;</span><span class="sr">Previous record</span>\n        </button>\n        <p class="crate__pos" aria-hidden="true"><span data-pos>01</span> / <span data-total>${two(records.length)}</span></p>\n        <button class="crate__open" type="button" data-index-open aria-controls="crate-index" aria-expanded="false">Search</button>\n        <button class="crate__arrow" type="button" data-step="1">\n          <span aria-hidden="true">&#8594;</span><span class="sr">Next record</span>\n        </button>\n        <div class="crate__index" id="crate-index" data-index aria-label="Find a record">\n          <p class="crate__head"><span>Find a record</span><button class="crate__shut" type="button" data-index-shut>Close</button></p>\n          <label class="crate__q"><span class="sr">Search records</span><input type="search" data-q placeholder="artist, album, colour" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"></label>\n          <p class="crate__cats" role="group" aria-label="Show">${catBtns}</p>\n          <ol class="crate__dots">\n${dots}\n          </ol>\n          <p class="crate__none" data-none hidden>No records match.</p>\n        </div>`}\n      </nav>\n    </div>\n\n  </section>\n\n</main>\n\n\n<footer class="foot">\n  <p class="foot__how">\n${how.map(s => `    <span>${esc(s)}</span>`).join("\n")}\n  </p>\n  <p class="foot__line">\n    <span>${esc(contact.shipping)}</span>\n    <span>${esc(contact.meetup)}</span>\n    <span data-facts>${one ? `${stock.records.length} titles in the shop · all sealed` : `${records.length - pre} in the shop · ${pre ? `${pre} on pre-order · ` : ""}all sealed`}</span>\n    <span>Disc photos show the pressing, not your exact copy.</span>\n    <span>Cover art via Cover Art Archive and Discogs.</span>\n  </p>\n</footer>\n\n<script src="${v.boot}" defer><\/script>\n<script src="${v.crate}" defer><\/script>\n${ORDER.endpoint ? `<script type="application/json" id="delivery">${deliveryJson}<\/script>\n<script src="${v.fx}" defer><\/script>\n<script src="${v.order}" defer><\/script>\n<script src="${v.cart}" defer><\/script>\n` : ""}</body>\n</html>\n`;
}

function thanksPage(contact, v, hasQr) {
    const ent = s => s.replace(/./g, c => `&#${c.charCodeAt(0)};`);
    const entmail = ent(`${ORDER.inbox[0]}@${ORDER.inbox[1]}`);
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0a0a">
<meta name="robots" content="noindex">
<title>INODERECORDS · order placed</title>
<link rel="icon" href="brand/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${v.css}">
<script>try{var o=JSON.parse(localStorage.getItem('inode.order')||'null');if(o&&o.ino&&!o.seen&&Date.now()-(+o.at||0)<6e5&&!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches))document.documentElement.classList.add('tx');}catch(e){}<\/script>
</head>
<body>

<div class="scan" aria-hidden="true"></div>
<div class="frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>

<header class="bar">
  <h1 class="bar__name" aria-label="INODERECORDS">${wordmark}</h1>
  <a class="bar__cta" href="${esc(contact.page)}">Message us</a>
</header>

<main class="done">

  <section data-order hidden>
    <p class="done__hud">Thank you · order placed</p>
    <p class="done__ref">Order number <span data-ino></span></p>
    <ul class="done__items" data-items></ul>
    <p class="done__payhud">Pay exactly</p>
    <p class="done__total" data-total></p>
    <p class="done__until">We’re holding your records until <span data-until></span>, Philippine time. After that, unpaid records go back on the shelf.</p>
${hasQr ? `    <div class="done__scan"><img class="done__qr" src="${v.qr}" alt="InstaPay QR code for INODERECORDS" width="240" height="240"></div>
    <p class="done__paynote">InstaPay QR · works with GCash, Maya and bank apps<span data-pay></span></p>
    <p class="done__phone">On your phone? Screenshot this QR, then upload it from your app’s QR scanner.</p>
` : `    <p class="done__paynote">We email you the payment details from the shop address.</p>
`}    <ol class="done__steps">
      <li>Pay exactly <span data-total></span> with the QR.</li>
      <li>Screenshot the receipt.</li>
      <li>Reply to your confirmation email with the screenshot, and we’ll confirm by email. Can’t find the email? Check spam, or send it to <a class="done__mail" data-mail href="./">the shop address</a>.</li>
    </ol>
    <p class="done__ship" data-next>We’ll email you the delivery details.</p>
  </section>

  <section data-noorder hidden>
    <p class="done__hud">No order to show</p>
    <p class="done__nonetext">Order pages open in the browser you ordered from, for 24 hours. Your confirmation email has the QR, the exact total and the steps. Can’t find it? Check spam, or <a class="done__mail" href="${esc(contact.page)}">message us</a>.</p>
  </section>

  <noscript>
    <p class="done__hud">Order placed</p>
    <p class="done__nonetext">Your confirmation email has the QR, the exact total and the steps. Reply to it with your payment screenshot&nbsp;· ${entmail}</p>
  </noscript>

  <a class="done__back" href="./">&#8592; Back to the records</a>
</main>

<script>
(function () {
  'use strict';
  var HOLD = 24 * 3600 * 1000;
  var o = null;
  try { o = JSON.parse(localStorage.getItem('inode.order') || 'null'); } catch (e) {}
  var until = o ? (Number(o.until) || (Number(o.at) || 0) + HOLD) : 0;
  var live = !!(o && o.ino && until > Date.now());
  if (o && !live) { try { localStorage.removeItem('inode.order'); } catch (e) {} }
  if (!live) { document.querySelector('[data-noorder]').hidden = false; return; }
  document.querySelector('[data-order]').hidden = false;
  document.querySelector('[data-ino]').textContent = o.ino;
  var span = function (cls, text) {
    var s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  };
  var art = function (src) {
    if (src && src.indexOf('art/') === 0 && /^[A-Za-z0-9._-]+$/.test(src.slice(4))) {
      var im = document.createElement('img');
      im.className = 'done__cover';
      im.src = src;
      im.alt = '';
      im.width = 52;
      im.height = 52;
      return im;
    }
    var b = span('done__cover done__cover--blank', '');
    b.setAttribute('aria-hidden', 'true');
    return b;
  };
  var items = o.items && o.items.length ? o.items : [];
  var ul = document.querySelector('[data-items]');
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var li = document.createElement('li');
    li.appendChild(art(it.art));
    var what = document.createElement('div');
    what.className = 'done__item-what';
    what.appendChild(span('done__item-artist', it.artist || ''));
    if (it.album) what.appendChild(span('done__item-album', it.album));
    if (it.detail) what.appendChild(span('done__item-detail', it.detail));
    li.appendChild(what);
    li.appendChild(span('done__item-px', it.price || ''));
    ul.appendChild(li);
  }
  var dv = o.delivery;
  if (dv && dv.label) {
    var dl = document.createElement('li');
    dl.className = 'done__item--ship';
    dl.appendChild(art(''));
    var dw = document.createElement('div');
    dw.className = 'done__item-what';
    dw.appendChild(span('done__item-detail', 'Delivery'));
    dw.appendChild(span('done__item-album', dv.label));
    dl.appendChild(dw);
    dl.appendChild(span('done__item-px', dv.fee || ''));
    ul.appendChild(dl);
    if (dv.next) document.querySelector('[data-next]').textContent = dv.next;
  }
  var ts = document.querySelectorAll('[data-total]');
  for (var j = 0; j < ts.length; j++) ts[j].textContent = o.total || '';
  var when;
  try {
    when = new Date(until).toLocaleString('en-US', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch (e) { when = new Date(until).toLocaleString(); }
  document.querySelector('[data-until]').textContent = when;
})();
(function () {
  'use strict';
  var P = ${JSON.stringify(ORDER.inbox)};
  var addr = P[0] + '\\u0040' + P[1];
  var m = document.querySelector('[data-mail]');
  if (m) { m.textContent = addr; m.setAttribute('href', 'mailto:' + addr); }
  var G = ${JSON.stringify(ORDER.gcash)};
  var p = document.querySelector('[data-pay]');
  if (p && G.number) {
    p.textContent = ' · or send to ' + G.number + (G.name ? ' (' + G.name + ')' : '');
  }
})();
<\/script>
<script src="${v.fx}" defer><\/script>
<script src="${v.tx}" defer><\/script>
</body>
</html>
`;
}

const stock = JSON.parse(await readFile(join(HERE, "stock.json"), "utf8"));

const closed = stock.records.filter(r => closesAt(r) < Date.now());

stock.records = stock.records.filter(r => closesAt(r) >= Date.now());

if (closed.length) console.log(`closed      ${closed.map(r => r.id).join(", ")} (pre-order ended, left off the site)`);

const art = await artwork();

const disc = await discs();

const v = {
    css: await stamped("style.css"),
    boot: await stamped("boot.js"),
    crate: await stamped("crate.js"),
    order: await stamped("order.js"),
    cart: await stamped("cart.js"),
    fx: await stamped("fx.js"),
    tx: await stamped("tx.js"),
    og: await stamped("brand/og.png"),
    qr: await stamped("pay/gcash.png")
};

const free = await freeCounts();

const freeOf = r => free && free.has(r.id) ? free.get(r.id) : r.qty;

const html = page(stock, art, disc, v);

await writeFile(join(HERE, "index.html"), html);

const hasQr = existsSync(join(HERE, "pay", "gcash.png"));

await writeFile(join(HERE, "ordered.html"), thanksPage(stock.contact, v, hasQr));

const built = [ html ];

const slugs = new Set;

await rm(join(HERE, "r"), { recursive: true, force: true });

for (const r of stock.records) {
    const slug = slugOf(r);
    if (!slug || slugs.has(slug)) throw new Error(`${r.id}: record page address "${slug}" is empty or already taken`);
    slugs.add(slug);
    const out = page(stock, art, disc, v, { record: r, free: freeOf(r) });
    await mkdir(join(HERE, "r", slug), { recursive: true });
    await writeFile(join(HERE, "r", slug, "index.html"), out);
    built.push(out);
}

const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

await writeFile(join(HERE, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` + [ `${ORDER.site}/`, ...stock.records.map(urlOf) ].map(u => `  <url><loc>${u}</loc><lastmod>${today}</lastmod></url>`).join("\n") + `\n</urlset>\n`);

await writeFile(join(HERE, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${ORDER.site}/sitemap.xml\n`);

for (const r of stock.records) {
    for (const [k, val] of Object.entries(r)) {
        if (k.startsWith("_") && built.some(h => h.includes(String(val)))) {
            throw new Error(`owner-only field ${r.id}.${k} reached the page`);
        }
    }
}

console.log(`record pages ${stock.records.length} in r/, plus sitemap.xml and robots.txt (availability ${free ? "live" : "from stock.json"})`);

for (const r of stock.records) console.log(`  ${r.id.padEnd(12)} ${(r.preorder ? "pre-order" : freeOf(r) > 0 ? "in stock" : "sold out").padEnd(9)} /${pathOf(r)}`);

console.log(`index.html  ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB  ` + `${stock.records.length} records, ${stock.records.reduce((a, r) => a + r.qty, 0)} copies`);

console.log(ORDER.endpoint ? `orders      on: FormSubmit, ${hasQr ? "GCash QR on ordered.html" : "NO pay/gcash.png yet"}` : "orders      off: buy is the Messenger link until ORDER.endpoint is set");

let coverOnly = 0;

for (const r of stock.records) {
    const a = art.get(r.id);
    const d = disc.get(r.id);
    const shown = isCd(r) ? "jewel case" : d ? `${d.files.length} disc photo` : "cover only";
    if (!d && !isCd(r)) coverOnly++;
    console.log(`  ${r.id.padEnd(12)} ${shown.padEnd(14)} ${a || "NO ARTWORK"}`);
}

if (coverOnly) {
    console.log(`\n${coverOnly} record(s) render cover-only: no confirmed photo of that pressing.\n` + 'Run `node disc.mjs` to try, and pin the release with "discogs" in stock.json\n' + "when it reports the wrong pressing.");
}