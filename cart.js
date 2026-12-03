(function() {
    "use strict";
    var seed = document.querySelector(".order__form");
    if (!seed) return;
    var ACTION = seed.getAttribute("action");
    var NEXT = (seed.querySelector('[name="_next"]') || {
        value: ""
    }).value;
    var EPOCH = Date.UTC(2026, 0, 1);
    var KEY = "inode.cart";
    var HOLD = 24 * 3600 * 1e3;
    var CLAIM = {
        url: document.body.getAttribute("data-claim-url") || "",
        key: document.body.getAttribute("data-claim-key") || ""
    };
    var WAYS = [];
    try {
        WAYS = JSON.parse((document.getElementById("delivery") || {}).textContent || "[]") || [];
    } catch (e) {
        WAYS = [];
    }
    var ship = null;
    var FX = window.INODE_FX || null;
    var FB = (document.querySelector(".bar__cta") || {}).href || "";
    var recs = {};
    var order = [];
    var lis = document.querySelectorAll(".rec[data-title]");
    for (var i = 0; i < lis.length; i++) {
        var li = lis[i];
        var cl = li.getAttribute("data-closes");
        var shut = !!cl && Date.now() > Date.parse(cl.length > 10 ? cl : cl + "T23:59:59+08:00");
        recs[li.id] = {
            id: li.id,
            title: li.getAttribute("data-title"),
            artist: li.getAttribute("data-artist") || li.getAttribute("data-title"),
            album: li.getAttribute("data-album") || "",
            detail: li.getAttribute("data-detail") || "",
            art: li.getAttribute("data-art") || "",
            price: parseInt(li.getAttribute("data-price"), 10) || 0,
            shelf: shut ? 0 : parseInt(li.getAttribute("data-qty"), 10) || 1,
            qty: shut ? 0 : parseInt(li.getAttribute("data-qty"), 10) || 1,
            closed: shut,
            btn: null
        };
        order.push(li.id);
    }
    function load() {
        try {
            var c = JSON.parse(localStorage.getItem(KEY) || "[]");
            var n = {};
            var out = [];
            for (var i = 0; i < c.length; i++) {
                var id = c[i];
                if (!recs[id]) continue;
                n[id] = (n[id] || 0) + 1;
                if (n[id] <= recs[id].qty) out.push(id);
            }
            return out;
        } catch (e) {
            return [];
        }
    }
    function save() {
        try {
            localStorage.setItem(KEY, JSON.stringify(cart));
        } catch (e) {}
    }
    var cart = load();
    var peso = function(n) {
        return "₱" + n.toLocaleString("en-US");
    };
    var esc = function(s) {
        return String(s).replace(/[&<>"']/g, function(c) {
            return {
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;"
            }[c];
        });
    };
    var count = function(id) {
        var k = 0;
        for (var i = 0; i < cart.length; i++) if (cart[i] === id) k++;
        return k;
    };
    var total = function() {
        var t = 0;
        for (var i = 0; i < cart.length; i++) t += recs[cart[i]].price;
        return t;
    };
    var copies = function(k) {
        return k > 1 ? " · " + k + " copies" : "";
    };
    var feeText = function(d) {
        return d.dm ? "Message us" : d.fee === 0 ? "Free" : peso(d.fee);
    };
    var way = function() {
        for (var i = 0; i < WAYS.length; i++) if (WAYS[i].id === ship) return WAYS[i];
        return null;
    };
    var grand = function() {
        var d = way();
        return total() + (d && !d.dm && typeof d.fee === "number" ? d.fee : 0);
    };
    var option = function(d) {
        return '<option value="' + esc(d.id) + '">' + esc(d.label) + " · " + esc(d.dm ? "message us" : feeText(d)) + "</option>";
    };
    var topbar = document.querySelector(".bar");
    var icon = document.createElement("button");
    icon.type = "button";
    icon.className = "bar__cart";
    icon.setAttribute("aria-expanded", "false");
    icon.setAttribute("aria-label", "Cart");
    icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' + '<path d="M3 4h3l2.6 12H20"/><path d="M6.6 6h14.2l-1.9 8H8.3"/>' + '<rect x="9" y="18.6" width="2.6" height="2.6" fill="currentColor" stroke="none"/>' + '<rect x="16.4" y="18.6" width="2.6" height="2.6" fill="currentColor" stroke="none"/></svg>' + '<span class="bar__cart-n" data-cart-badge hidden></span>';
    if (topbar) topbar.appendChild(icon);
    var HINT_PH = "So the courier can reach you.";
    var BAD_PH = "Please use a PH mobile number, like 0917 123 4567.";
    var mobile = function(v) {
        var d = String(v || "").replace(/[\s().\-]/g, "");
        if (/^\+?63\d{10}$/.test(d)) d = "0" + d.replace(/^\+?63/, ""); else if (/^9\d{9}$/.test(d)) d = "0" + d;
        return /^09\d{9}$/.test(d) ? d.slice(0, 4) + " " + d.slice(4, 7) + " " + d.slice(7) : "";
    };
    var field = function(id, label, control, hint) {
        return '<div class="cart__field"><label class="order__label" for="' + id + '">' + label + "</label>" + '<span class="cart__in">' + control + "</span>" + (hint ? '<p class="cart__hint">' + hint + "</p>" : "") + "</div>";
    };
    var box = document.createElement("aside");
    box.className = "cart";
    box.hidden = true;
    box.setAttribute("aria-label", "Cart");
    box.innerHTML = '<div class="cart__head"><span class="cart__title" data-cart-n>Cart</span>' + '<button class="cart__close" type="button">Close</button></div>' + '<p class="cart__empty" hidden>Your cart is empty.</p>' + '<form class="cart__panel" method="POST">' + '<input type="text" name="_honey" class="order__hp" tabindex="-1" autocomplete="off">' + '<p class="cart__note" data-note hidden role="status"></p>' + '<ul class="cart__items"></ul>' + (WAYS.length ? '<div class="cart__field cart__dl"><label class="order__label" for="cart-dl">Delivery</label>' + '<span class="cart__in"><select class="order__email order__select" id="cart-dl" name="ship" required><option value="" disabled selected hidden>Choose one</option>' + WAYS.map(option).join("") + "</select></span></div>" + '<div class="cart__dm" hidden><p class="cart__dm-text" data-dm></p>' + '<a class="btn btn--buy cart__dm-go" href="' + esc(FB) + '" target="_blank" rel="noopener">Message us</a></div>' : "") + '<div class="cart__order">' + '<div class="cart__sum">' + (WAYS.length ? '<div class="cart__line"><span>Records</span><span data-cart-sub></span></div>' + '<div class="cart__line"><span>Delivery</span><span data-cart-ship>Choose above</span></div>' : "") + '<div class="cart__line cart__line--total"><span>Total</span><span data-cart-total></span></div></div>' + '<div class="cart__fields">' + field("cart-em", "Email", '<input class="order__email" id="cart-em" type="email" name="email" required ' + 'maxlength="254" autocomplete="email" placeholder="you@gmail.com">', "We’ll send your order confirmation here.") + field("cart-nm", "Name", '<input class="order__email" id="cart-nm" type="text" name="name" required ' + 'maxlength="120" autocomplete="name" placeholder="Juan Dela Cruz">') + field("cart-ph", "Mobile number", '<input class="order__email" id="cart-ph" type="tel" name="phone" required ' + 'inputmode="tel" autocomplete="tel" maxlength="20" placeholder="0917 123 4567">', HINT_PH) + field("cart-ad", "Delivery address", '<textarea class="order__email order__area" id="cart-ad" name="address" required ' + 'maxlength="500" autocomplete="street-address" rows="3" ' + 'placeholder="Street, barangay, city"></textarea>') + "</div>" + '<button class="btn btn--buy order__send" type="submit"><span class="order__send-t">Place order</span><i class="order__bar" aria-hidden="true"></i></button>' + '<p class="order__fine">We’ll hold your records for 24 hours while you pay.</p>' + "</div></form>";
    document.body.appendChild(box);
    var badge = icon.querySelector("[data-cart-badge]");
    var panel = box.querySelector(".cart__panel");
    var list = box.querySelector(".cart__items");
    var nEl = box.querySelector("[data-cart-n]");
    var tEl = box.querySelector("[data-cart-total]");
    var empty = box.querySelector(".cart__empty");
    var note = box.querySelector("[data-note]");
    var send = box.querySelector(".order__send");
    var sendT = send.querySelector(".order__send-t");
    var closer = box.querySelector(".cart__close");
    var subEl = box.querySelector("[data-cart-sub]");
    var shipEl = box.querySelector("[data-cart-ship]");
    var dmBox = box.querySelector(".cart__dm");
    var dmText = box.querySelector("[data-dm]");
    var orderBox = box.querySelector(".cart__order");
    var phone = box.querySelector("#cart-ph");
    var phoneHint = phone.parentNode.parentNode.querySelector(".cart__hint");
    function checkPhone(show, tidy) {
        var v = phone.value.trim();
        var ok = mobile(v);
        var bad = !!v && !ok;
        phone.setCustomValidity(bad ? BAD_PH : "");
        if (show || !bad) {
            phoneHint.textContent = bad ? BAD_PH : HINT_PH;
            phoneHint.classList.toggle("is-bad", bad);
        }
        if (tidy && ok && phone.value !== ok) phone.value = ok;
        return !bad;
    }
    phone.addEventListener("input", function() {
        checkPhone(phoneHint.classList.contains("is-bad"), false);
    });
    phone.addEventListener("change", function() {
        checkPhone(true, true);
    });
    phone.addEventListener("invalid", function() {
        if (phone.value.trim()) checkPhone(true, false);
    });
    panel.addEventListener("change", function(e) {
        if (!e.target || e.target.id !== "cart-dl") return;
        ship = e.target.value || null;
        var d = way();
        var dm = !!(d && d.dm);
        if (dmBox) {
            dmBox.hidden = !dm;
            dmText.textContent = dm ? d.note : "";
        }
        orderBox.hidden = dm;
        var ctl = orderBox.querySelectorAll("input, textarea, button");
        for (var i = 0; i < ctl.length; i++) ctl[i].disabled = dm;
        render();
    });
    function setOpen(open) {
        var was = !box.hidden;
        box.hidden = !open;
        icon.setAttribute("aria-expanded", open ? "true" : "false");
        if (!open) return;
        if (!was && FX) FX.tune(box.getBoundingClientRect(), {
            z: 41,
            ms: 280
        });
        closer.focus();
    }
    icon.addEventListener("click", function() {
        setOpen(box.hidden);
    });
    closer.addEventListener("click", function() {
        setOpen(false);
        icon.focus();
    });
    document.addEventListener("keydown", function(e) {
        if (e.key === "Escape" && !box.hidden) {
            setOpen(false);
            icon.focus();
        }
    });
    for (var j = 0; j < order.length; j++) {
        (function(r) {
            var li = document.getElementById(r.id);
            var buy = li.querySelector(".rec__buy");
            if (!buy) return;
            var d = buy.querySelector(".order");
            if (d) d.hidden = true;
            var b = document.createElement("button");
            b.type = "button";
            b.className = "btn btn--buy cart__add";
            b.addEventListener("click", function() {
                if (count(r.id) >= r.qty) return;
                var had = cart.length;
                cart.push(r.id);
                save();
                render();
                if (!FX || FX.calm()) return;
                badge.hidden = !had;
                badge.textContent = had ? String(had) : "";
                FX.flick(b, "is-blip", 360);
                FX.decode(b, b.textContent, 360);
                FX.trace(b, icon, function() {
                    badge.hidden = !cart.length;
                    FX.decode(badge, String(cart.length), 160);
                    FX.flick(icon, "is-tear", 120);
                });
            });
            r.btn = b;
            buy.appendChild(b);
        })(recs[order[j]]);
    }
    function render() {
        for (var i = 0; i < order.length; i++) {
            var r = recs[order[i]];
            if (!r.btn) continue;
            var k = count(r.id);
            var gone = r.qty <= 0;
            var full = !gone && k >= r.qty;
            clearInterval(r.btn._dec);
            r.btn.textContent = gone ? (r.closed ? "CLOSED" : "SOLD") : k === 0 ? "ADD TO CART" : full ? "IN CART" : "IN CART · ADD ANOTHER";
            r.btn.disabled = gone || full;
            r.btn.classList.toggle("cart__add--in", !gone && k > 0);
            r.btn.classList.toggle("cart__add--gone", gone);
            var tag = document.getElementById(r.id).querySelector(".tag--on");
            if (tag && gone) tag.textContent = r.closed ? "CLOSED" : "SOLD";
        }
        var n = cart.length;
        clearInterval(badge._dec);
        badge.hidden = !n;
        badge.textContent = n;
        icon.setAttribute("aria-label", n ? "Cart, " + (n === 1 ? "1 record" : n + " records") : "Cart");
        if (!n) {
            empty.hidden = false;
            panel.hidden = true;
            tEl.textContent = "";
            nEl.textContent = "Cart";
            return;
        }
        empty.hidden = true;
        panel.hidden = false;
        nEl.textContent = "Cart · " + (n === 1 ? "1 record" : n + " records");
        var d = way();
        if (subEl) subEl.textContent = peso(total());
        if (shipEl) shipEl.textContent = d ? feeText(d) : "Choose above";
        tEl.textContent = peso(grand());
        var rows = "";
        for (var i = 0; i < order.length; i++) {
            var r = recs[order[i]];
            var k = count(r.id);
            if (!k) continue;
            rows += '<li class="cart__item"><div class="cart__what">' + '<span class="cart__artist">' + esc(r.artist) + "</span>" + (r.album ? '<span class="cart__album">' + esc(r.album) + "</span>" : "") + '<span class="cart__detail">' + esc(r.detail) + copies(k) + "</span>" + '</div><div class="cart__side"><span class="cart__px">' + peso(r.price * k) + "</span>" + '<button class="cart__rm" type="button" data-rm="' + esc(r.id) + '" ' + 'aria-label="Remove ' + esc(r.title) + '">Remove</button></div></li>';
        }
        list.innerHTML = rows;
    }
    list.addEventListener("click", function(e) {
        var b = e.target.closest("[data-rm]");
        if (!b) return;
        var id = b.getAttribute("data-rm");
        for (var i = cart.length - 1; i >= 0; i--) {
            if (cart[i] === id) {
                cart.splice(i, 1);
                break;
            }
        }
        note.hidden = true;
        save();
        render();
        if (cart.length) closer.focus();
    });
    function refreshAvail(then) {
        if (!CLAIM.url) {
            if (then) then();
            return;
        }
        fetch(CLAIM.url + "/rest/v1/shop_availability?select=record,free", {
            headers: {
                apikey: CLAIM.key,
                Authorization: "Bearer " + CLAIM.key
            }
        }).then(function(r) {
            return r.json();
        }).then(function(rows) {
            if (!rows || !rows.length) {
                if (then) then();
                return;
            }
            for (var i = 0; i < rows.length; i++) {
                var r = recs[rows[i].record];
                if (!r) continue;
                var free = parseInt(rows[i].free, 10);
                if (!isNaN(free)) r.qty = Math.max(0, Math.min(r.shelf, free));
            }
            cart = load();
            save();
            render();
            if (then) then();
        }).catch(function() {
            if (then) then();
        });
    }
    function itemsOf() {
        var out = [];
        for (var i = 0; i < order.length; i++) {
            var r = recs[order[i]];
            var k = count(r.id);
            if (k) out.push({
                artist: r.artist,
                album: r.album,
                detail: r.detail + copies(k),
                price: peso(r.price * k),
                art: r.art
            });
        }
        return out;
    }
    var claimed = false;
    var busy = false;
    function setBusy(on) {
        busy = on;
        send.disabled = on;
        send.classList.toggle("is-busy", on);
        sendT.textContent = on ? "Placing order" : "Place order";
        panel.setAttribute("aria-busy", on ? "true" : "false");
    }
    function leave(go) {
        var gone = false;
        var once = function() {
            if (gone) return;
            gone = true;
            go();
        };
        setTimeout(once, 1200);
        if (FX) FX.decay({
            done: once
        }); else once();
    }
    function buildFields(ino) {
        var old = panel.querySelectorAll("[data-gen]");
        for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
        var lines = [];
        for (var i = 0; i < order.length; i++) {
            var r = recs[order[i]];
            var k = count(r.id);
            if (k) lines.push(r.title + (k > 1 ? " ×" + k : "") + " · " + peso(r.price * k));
        }
        var what = cart.length === 1 ? recs[cart[0]].title : cart.length + " records";
        var d = way();
        var dText = d ? d.label + " · " + feeText(d) : "";
        var reply = "We received your order, " + ino + ": " + lines.join("; ") + (dText ? ". Delivery: " + dText : "") + ". Total " + peso(grand()) + ". " + "We’ll hold your records for 24 hours while you pay. " + "To pay, open " + NEXT + " in the browser you ordered from and scan the QR with GCash, Maya or any bank app. " + "Then send your payment screenshot to the shop email shown on that page. " + (d ? d.next + " " : "") + "INODERECORDS · Quezon City";
        var add = function(n, v) {
            var inp = document.createElement("input");
            inp.type = "hidden";
            inp.name = n;
            inp.value = v;
            inp.setAttribute("data-gen", "");
            panel.appendChild(inp);
        };
        add("_subject", "Order · " + what + " · " + peso(grand()) + " · " + ino);
        add("_template", "table");
        add("_next", NEXT);
        add("_autoresponse", reply);
        add("order", ino);
        add("records", lines.join("\n"));
        if (dText) add("delivery", dText);
        add("total", peso(grand()));
        panel.setAttribute("action", ACTION);
        return lines;
    }
    function sendOff(ino, until) {
        var at = Date.now();
        var u = until ? Date.parse(until) : NaN;
        var d = way();
        try {
            localStorage.setItem("inode.order", JSON.stringify({
                ino: ino,
                items: itemsOf(),
                delivery: d ? {
                    id: d.id,
                    label: d.label,
                    fee: feeText(d),
                    next: d.next
                } : null,
                total: peso(grand()),
                at: at,
                until: isNaN(u) ? at + HOLD : u
            }));
            localStorage.removeItem(KEY);
        } catch (e) {}
    }
    panel.addEventListener("submit", function(e) {
        var chosen = way();
        if (!cart.length || busy || chosen && chosen.dm) {
            e.preventDefault();
            return;
        }
        var ino = "ino 0x" + Math.max(1, Math.round((Date.now() - EPOCH) / 1e3)).toString(16).toUpperCase();
        var lines = buildFields(ino);
        if (!CLAIM.url || claimed) {
            sendOff(ino, "");
            return;
        }
        e.preventDefault();
        setBusy(true);
        note.hidden = true;
        var items = [];
        for (var i = 0; i < order.length; i++) {
            var k = count(order[i]);
            if (k) items.push({
                record: order[i],
                n: k
            });
        }
        var value = function(sel) {
            var el = panel.querySelector(sel);
            return el ? el.value : "";
        };
        fetch(CLAIM.url + "/functions/v1/order", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                items: items,
                buyer: value("#cart-em"),
                name: value("#cart-nm"),
                phone: mobile(value("#cart-ph")) || value("#cart-ph"),
                address: value("#cart-ad"),
                ino: ino,
                lines: lines,
                rows: itemsOf(),
                delivery: way() ? {
                    id: way().id,
                    label: way().label,
                    fee: way().fee,
                    next: way().next
                } : null,
                total: peso(grand())
            })
        }).then(function(r) {
            return r.json();
        }).then(function(res) {
            if (res && res.ok === false && (res.why === "claimed" || res.why === "unknown")) {
                var r = recs[res.record];
                var name = r ? r.artist + (r.album ? ", " + r.album : "") : res.record;
                for (var i = cart.length - 1; i >= 0; i--) {
                    if (cart[i] === res.record) cart.splice(i, 1);
                }
                save();
                note.textContent = "Sorry, " + name + " just sold. We’ve taken it out of your cart.";
                note.hidden = false;
                setBusy(false);
                refreshAvail();
                render();
                setOpen(true);
                return;
            }
            if (res && res.ok === false && res.why === "bad cart") {
                note.textContent = "Sorry, something didn’t go through. Please check your details and try again, or message us and we’ll help.";
                note.hidden = false;
                setBusy(false);
                return;
            }
            if (res && res.ok === true && res.mailed === true) {
                sendOff(ino, res.until);
                leave(function() {
                    window.location.assign("ordered.html");
                });
                return;
            }
            claimed = true;
            sendOff(ino, res && res.until);
            leave(function() {
                panel.submit();
            });
        }).catch(function() {
            claimed = true;
            sendOff(ino, "");
            leave(function() {
                panel.submit();
            });
        });
    });
    window.addEventListener("pageshow", function(e) {
        if (!e.persisted) return;
        if (FX) FX.sweep();
        cart = load();
        claimed = false;
        setBusy(false);
        setOpen(false);
        render();
        refreshAvail();
    });
    refreshAvail();
    render();
})();
