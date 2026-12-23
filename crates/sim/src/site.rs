//! La sede: quote dei due piani, varchi, zone, batteria, pacco di Natale, badge, trappole.

use crate::*;
use std::f32::consts::TAU;

/// I volumi del pacco hanno questo numero più il posto.
pub const GIFT_TAG: u32 = 100;
pub const GRAVITY: f32 = 18.0;
/// Dislivello che si scende camminando; oltre, si cade.
const EDGE: f32 = 0.35;
const REACH: f32 = player::USE_RANGE;
/// Oltre questa quota di differenza ci si trova su due piani diversi.
pub const SAME: f32 = 1.5;

/// Cosa si può usare (`target`).
pub mod what {
    pub const NONE: u32 = 0;
    pub const RACK: u32 = 1;
    pub const GATE: u32 = 2;
    pub const MAIN: u32 = 3;
    pub const SWITCH: u32 = 4;
    pub const BADGE: u32 = 5;
    pub const TRAP: u32 = 6;
    pub const GIFT: u32 = 8;
    /// L'arma nel pacco aperto.
    pub const TAKE: u32 = 9;
    pub const GRENADE: u32 = 10;
    pub const INVERTER: u32 = 11;
    pub const MACHINE: u32 = 12;
}

/// Tipi di `Point`.
mod kind {
    pub const MAIN: u32 = 1;
    pub const SWITCH: u32 = 2;
    pub const BADGE: u32 = 3;
    pub const TRAP: u32 = 4;
    pub const GRENADE: u32 = 6;
    pub const INVERTER: u32 = 7;
    pub const MACHINE: u32 = 8;
}

pub mod badge {
    pub const SAFETY: u32 = 1;
    pub const OVERTIME: u32 = 2;
    pub const KEEPER: u32 = 3;
}

/// Le macchine: `arg` del loro punto.
pub mod perk {
    pub const RELOAD: u32 = 1;
    pub const SPEED: u32 = 2;
    pub const RATE: u32 = 3;
    pub const HEALTH: u32 = 4;
    /// Non resta addosso al giocatore: vale per l'arma che ha in mano.
    pub const POWER: u32 = 5;
}

/// Perché non si può (`ev::REFUSE`).
mod why {
    pub const DARK: u32 = 1;
    pub const WAIT: u32 = 2;
    pub const FULL: u32 = 3;
    pub const NO_GRID: u32 = 4;
    pub const NO_INVERTER: u32 = 5;
}

pub mod trap {
    pub const LIGHTS: usize = 0;
    pub const TREE: usize = 1;
    pub const SHUTTER: usize = 2;
}

// ---- Quote ----

pub(crate) fn on_stairs(m: &Map, x: f32, z: f32) -> bool {
    let s = &m.stairs;
    x > s.x1 && x < s.x2 && z > s.z1 && z < s.z2
}

fn in_hole(m: &Map, x: f32, z: f32) -> bool {
    let h = &m.hole;
    x > h[0] && x < h[2] && z > h[1] && z < h[3]
}

/// Piano in cui si trova chi arriva in (x, z) dal piano `from`.
pub fn floor_at(m: &Map, x: f32, z: f32, from: u32) -> u32 {
    if on_stairs(m, x, z) {
        (z < m.stairs.mid) as u32
    } else if from == 1 && in_hole(m, x, z) {
        0
    } else {
        from
    }
}

pub fn ground(m: &Map, x: f32, z: f32, floor: u32) -> f32 {
    if !on_stairs(m, x, z) {
        return floor as f32 * FLOOR;
    }
    let s = &m.stairs;
    let up = ((x - s.x1) / (s.top - s.x1)).min(1.0) * FLOOR / 2.0;
    if z < s.mid { FLOOR - up } else { up }
}

/// Tiene i piedi per terra, o fa cadere.
pub fn settle(m: &Map, x: f32, z: f32, floor: &mut u32, y: &mut f32, vy: &mut f32) {
    *floor = floor_at(m, x, z, *floor);
    let g = ground(m, x, z, *floor);
    if *y > g + EDGE {
        *vy -= GRAVITY * DT;
        *y = (*y + *vy * DT).max(g);
    } else {
        *y = g;
        *vy = 0.0;
    }
}

/// Come `settle`, per chi gioca: sa anche saltare.
pub fn stand(m: &Map, p: &mut Player) {
    p.floor = floor_at(m, p.x, p.z, p.floor);
    // Saltato oltre il bordo e tornato indietro in volo: è ancora all'altezza del ballatoio, si posa di sopra.
    if p.floor == 0 && p.y > FLOOR - EDGE && !in_hole(m, p.x, p.z) && !on_stairs(m, p.x, p.z) {
        p.floor = 1;
    }
    let g = ground(m, p.x, p.z, p.floor);
    if p.y > g + EDGE {
        p.air = 1;
    }
    if p.air != 0 {
        p.vy -= GRAVITY * DT;
        p.y += p.vy * DT;
        if p.y > g || p.vy > 0.0 {
            p.y = p.y.max(g);
            return;
        }
    }
    (p.y, p.vy, p.air) = (g, 0.0, 0);
}

/// Chi cade nel vuoto non passa attraverso il solaio del ballatoio: finché la testa è più su, resta nel vuoto.
pub fn keep_off_slab(m: &Map, p: &Player, x: &mut f32, z: &mut f32) {
    if p.floor == 0 && p.y <= FLOOR - EDGE && p.y > FLOOR - 1.9 && in_hole(m, p.x, p.z) {
        let h = &m.hole;
        *x = x.clamp(h[0] + 0.01, h[2] - 0.01);
        *z = z.clamp(h[1] + 0.01, h[3] - 0.01);
    }
}

pub fn zone_at(m: &Map, x: f32, z: f32, floor: u32) -> Option<u32> {
    m.rooms[..m.n_rooms as usize].iter().find(|r| r.floor == floor && x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2).map(|r| r.zone)
}

pub fn has(p: &Player, b: u32) -> bool {
    p.badges.contains(&b)
}

/// Il giocatore ha pagato questa macchina.
pub fn boosted(p: &Player, k: u32) -> bool {
    p.perks >> k & 1 != 0
}

/// Salute piena, contando la macchina.
pub fn max_hp(c: &Cfg, p: &Player) -> f32 {
    c.hp * if boosted(p, perk::HEALTH) { c.perk_hp } else { 1.0 }
}

// ---- Varchi e zone ----

fn set_group(w: &mut World, tag: u32, solid: bool) {
    for k in 0..w.map.n_boxes as usize {
        let b = &mut w.map.boxes[k];
        if b.tag != tag {
            continue;
        }
        b.flags = if solid { b.full } else { 0 };
        let b = *b;
        if w.m.authority != 0 && b.full & MOVE != 0 {
            w.nav.patch(&w.map, &b);
        }
    }
}

fn gate_open(w: &World, g: usize) -> bool {
    let (k, s) = (&w.map.gates[g], &w.site);
    let both = s.zones >> k.za & 1 != 0 && s.zones >> k.zb & 1 != 0;
    both && w.m.wave >= k.wave && !(k.shutter != 0 && s.trap_t[trap::SHUTTER] > 0.0)
}

fn refresh_gates(w: &mut World) {
    for g in 0..w.map.n_gates as usize {
        let open = gate_open(w, g);
        if open == (w.site.gates >> g & 1 != 0) {
            continue;
        }
        w.site.gates ^= 1 << g;
        set_group(w, g as u32 + 1, !open);
        let k = w.map.gates[g];
        if open && k.wave > 0 {
            w.event(ev::GLASS, g as u32, 0, (k.x1 + k.x2) / 2.0, k.floor as f32 * FLOOR + 1.3, (k.z1 + k.z2) / 2.0);
        }
    }
}

/// Finestre e lucernari contano solo nelle zone aperte: da lì si entra e lì si ripara.
fn wake_openings(w: &mut World) {
    for o in &mut w.map.open[..w.map.n_open as usize] {
        o.active = w.site.zones >> o.zone & 1;
    }
}

fn open_zone(w: &mut World, zone: u32, by: usize) {
    w.site.zones |= 1 << zone;
    wake_openings(w);
    refresh_gates(w);
    let p = &w.players[by];
    let (x, y, z) = (p.x, p.y + 1.3, p.z);
    w.event(ev::OPEN, zone, by as u32, x, y, z);
}

fn stair_total(w: &World) -> u32 {
    let last = w.map.gates[..w.map.n_gates as usize].iter().filter(|g| g.floor == 0 && g.buy > 0).map(|g| g.buy - 1).max().unwrap_or(0);
    let players = w.joined.iter().sum::<u32>().max(1);
    (w.map.zone_cost[last as usize] + w.cfg.per_head * players as f32) as u32
}

/// La zona del piano di sopra è l'ultima dell'elenco: è l'unica che si paga a rate.
fn upstairs(m: &Map) -> u32 {
    m.gates[..m.n_gates as usize].iter().map(|g| g.buy).max().unwrap_or(0).saturating_sub(1)
}

/// Sede com'è all'inizio di una partita.
pub fn reset(w: &mut World) {
    let (gates, gift) = (w.site.gates, w.site.gift);
    // SAFETY: `Site` contiene solo numeri: tutti zeri è un valore valido.
    w.site = unsafe { std::mem::zeroed() };
    w.site.zones = 1;
    w.site.lit = 1;
    w.site.gates = gates;
    w.site.gift = gift;
    w.tough = [0; MAX_OPENINGS];
    for o in &mut w.map.open[..w.map.n_open as usize] {
        o.active = (o.zone == 0) as u32;
    }
    w.site.due = stair_total(w);
    refresh_gates(w);
    let spot = if w.map.n_gifts == 0 { u32::MAX } else { (w.rand() * w.map.n_gifts as f32) as u32 };
    move_gift(w, spot);
}

fn move_gift(w: &mut World, spot: u32) {
    for k in 0..w.map.n_gifts {
        set_group(w, GIFT_TAG + k, k == spot);
    }
    w.site.gift = spot;
}

pub fn open_everything(w: &mut World) {
    w.m.wave = 99;
    w.site.zones = u32::MAX;
    w.site.lit = u32::MAX;
    w.site.grid = 1;
    w.site.inverter = 1;
    wake_openings(w);
    refresh_gates(w);
}

/// Per le prove: zone già aperte e accese, come se qualcuno le avesse pagate.
pub fn open_zones(w: &mut World, zones: u32, lit: u32) {
    w.site.zones = zones | 1;
    w.site.lit = lit;
    w.site.grid = 1;
    w.site.inverter = 1;
    wake_openings(w);
    refresh_gates(w);
}

pub fn sync(w: &mut World, gates: u32, gift: u32) {
    let change = w.site.gates ^ gates;
    w.site.gates = gates;
    wake_openings(w);
    for g in 0..w.map.n_gates {
        if change >> g & 1 != 0 {
            set_group(w, g + 1, gates >> g & 1 == 0);
        }
    }
    if gift != w.site.gift {
        move_gift(w, gift);
    }
}

/// La somma per la scala dipende da quanti si è: se qualcuno se ne va può risultare già coperta.
fn check_stairs(w: &mut World, by: usize) {
    let up = upstairs(&w.map);
    if up == 0 || w.site.zones >> up & 1 != 0 {
        w.site.due = 0;
        return;
    }
    w.site.due = stair_total(w).saturating_sub(w.site.paid);
    if w.site.due == 0 {
        open_zone(w, up, by);
    }
}

// ---- Usare le cose ----

/// La cosa più vicina che si può usare, preferendo quella che si guarda.
pub fn target(w: &World, p: &Player) -> (u32, usize) {
    let (s, c) = (p.yaw as f32 * (TAU / 65536.0)).sin_cos();
    let mut best = (REACH, what::NONE, 0);
    let mut offer = |x: f32, z: f32, floor: u32, kind: u32, k: usize| {
        let (dx, dz) = (x - p.x, z - p.z);
        let d = dx.hypot(dz);
        if floor != p.floor || (p.y - floor as f32 * FLOOR).abs() > SAME || d > REACH {
            return;
        }
        let ahead = (-dx * s - dz * c) / d.max(0.05);
        let score = d - 0.7 * ahead.max(0.0);
        if score < best.0 {
            best = (score, kind, k);
        }
    };
    for (k, r) in w.map.racks[..w.map.n_racks as usize].iter().enumerate() {
        offer(r.x, r.z, r.floor, what::RACK, k);
    }
    for (k, g) in w.map.gates[..w.map.n_gates as usize].iter().enumerate() {
        let known = w.site.zones >> g.za & 1 != 0 || w.site.zones >> g.zb & 1 != 0;
        if g.buy > 0 && known && w.site.zones >> (g.buy - 1) & 1 == 0 {
            offer(p.x.clamp(g.x1, g.x2), p.z.clamp(g.z1, g.z2), g.floor, what::GATE, k);
        }
    }
    for (k, q) in w.map.points[..w.map.n_points as usize].iter().enumerate() {
        let kind = match q.kind {
            kind::MAIN if w.site.grid == 0 => what::MAIN,
            kind::MAIN => continue,
            kind::SWITCH => what::SWITCH,
            kind::BADGE => what::BADGE,
            kind::TRAP => what::TRAP,
            kind::GRENADE => what::GRENADE,
            kind::INVERTER => what::INVERTER,
            kind::MACHINE => what::MACHINE,
            _ => continue,
        };
        offer(q.x, q.z, q.floor, kind, k);
    }
    if (w.site.gift as usize) < w.map.n_gifts as usize {
        let g = w.map.gifts[w.site.gift as usize];
        match w.site.gift_state {
            0 => offer(g.x + g.nx * 0.3, g.z + g.nz * 0.3, g.floor, what::GIFT, 0),
            1 => {}
            _ => offer(g.x + g.nx * 0.3, g.z + g.nz * 0.3, g.floor, what::TAKE, 0),
        }
    }
    (best.1, best.2)
}

fn refuse(w: &mut World, i: usize, p: &Player, why: u32) {
    w.event(ev::REFUSE, i as u32, why, p.x, p.y + 1.2, p.z);
}

/// Toglie i kWh, o dice quanti ne servono.
fn pay(w: &mut World, i: usize, p: &mut Player, cost: u32) -> bool {
    if p.kwh < cost {
        w.event(ev::DENY, i as u32, cost, p.x, p.y + 1.2, p.z);
        return false;
    }
    p.kwh -= cost;
    w.stats[i].spent += cost;
    true
}

/// Mette un'arma in mano. Se c'era già, la riempie.
fn give(w: &World, p: &mut Player, id: u32) {
    let wc = &w.weapons[id as usize];
    let s = match p.weapon.iter().position(|x| *x == id) {
        Some(s) => s,
        None if p.weapon[1] == 0 => 1,
        None => p.slot as usize,
    };
    if p.weapon[s] != id {
        p.power[s] = 0;
    }
    p.weapon[s] = id;
    p.mag[s] = wc.mag as u32;
    p.reserve[s] = wc.reserve as u32;
    p.slot = s as u32;
    p.swap = player::SWAP_SECS;
    p.reload = 0.0;
    p.burst = 0;
}

/// Una macchina: cambia solo chi la paga, quindi anche il client può anticiparla.
fn machine(w: &mut World, i: usize, p: &mut Player, k: u32) {
    let s = p.slot as usize;
    let wc = w.weapons[p.weapon[s] as usize];
    let full = p.mag[s] >= wc.mag as u32 && p.reserve[s] >= wc.reserve as u32;
    let useless = if k == perk::POWER { p.power[s] != 0 && full } else { boosted(p, k) };
    if useless || !pay(w, i, p, w.cfg.k_machine[k as usize - 1] as u32) {
        return;
    }
    if k == perk::POWER {
        p.power[s] = 1;
        p.mag[s] = wc.mag as u32;
        p.reserve[s] = wc.reserve as u32;
        (p.reload, p.charge, p.burst, p.swap) = (0.0, 0.0, 0, player::SWAP_SECS);
    } else {
        p.perks |= 1 << k;
        if k == perk::HEALTH {
            p.hp = max_hp(&w.cfg, p);
        }
    }
    w.event(ev::PERK, i as u32, k, p.x, p.y + 1.2, p.z);
}

/// Premuto «usa». Armi alle rastrelliere, granate e macchine si anticipano sul client; ciò che è di tutti lo decide il server.
pub fn activate(w: &mut World, i: usize, p: &mut Player) {
    let (kind, k) = target(w, p);
    if kind == what::RACK {
        rack(w, i, p, k);
        return;
    }
    if kind == what::GRENADE {
        let max = w.cfg.grenade_max as u32;
        if p.grenades < max && pay(w, i, p, w.cfg.grenade_cost as u32) {
            p.grenades = max;
            w.event(ev::BUY, i as u32, 0, p.x, p.y + 1.2, p.z);
        }
        return;
    }
    if kind == what::MACHINE {
        machine(w, i, p, w.map.points[k].arg);
        return;
    }
    if w.m.authority == 0 {
        return;
    }
    let c = w.cfg;
    match kind {
        what::GATE => {
            let zone = w.map.gates[k].buy - 1;
            if zone == upstairs(&w.map) {
                let part = (c.instalment as u32).min(w.site.due);
                if pay(w, i, p, part) {
                    w.site.paid += part;
                    let left = w.site.due - part;
                    w.event(ev::PAID, i as u32, left, p.x, p.y + 1.3, p.z);
                    check_stairs(w, i);
                }
            } else if pay(w, i, p, w.map.zone_cost[zone as usize] as u32) {
                open_zone(w, zone, i);
            }
        }
        what::INVERTER => {
            if w.site.inverter == 0 {
                w.site.inverter = 1;
                w.site.lit |= 1 << 1;
                w.site.lit_at[1] = w.m.tick;
                w.event(ev::INVERTER, i as u32, 0, p.x, p.y + 1.3, p.z);
            }
        }
        what::MAIN => {
            if w.site.inverter == 0 {
                refuse(w, i, p, why::NO_INVERTER);
            } else {
                w.site.grid = 1;
                w.event(ev::GRID, i as u32, 0, p.x, p.y + 1.3, p.z);
            }
        }
        what::SWITCH => flip(w, i, p, w.map.points[k].arg),
        what::BADGE => {
            let q = w.map.points[k];
            let slot = p.badges.iter().position(|b| *b == 0);
            if has(p, q.arg) {
            } else if !lit(w, &q) {
                refuse(w, i, p, why::DARK);
            } else if slot.is_none() {
                refuse(w, i, p, why::FULL);
            } else if pay(w, i, p, c.k_badge[q.arg as usize - 1] as u32) {
                p.badges[slot.unwrap_or(0)] = q.arg;
                w.event(ev::BADGE, i as u32, q.arg, p.x, p.y + 1.3, p.z);
            }
        }
        what::TRAP => {
            let q = w.map.points[k];
            let t = q.arg as usize;
            if !lit(w, &q) {
                refuse(w, i, p, why::DARK);
            } else if w.site.trap_wait[t] > 0.0 {
                refuse(w, i, p, why::WAIT);
            } else if pay(w, i, p, c.k_trap as u32) {
                spring(w, t, &q, i);
            }
        }
        what::GIFT => {
            if pay(w, i, p, c.k_gift as u32) {
                roll(w, p);
                w.site.gift_state = 1;
                w.site.gift_t = c.gift_open;
                w.site.gift_by = i as u32;
                w.event(ev::GIFT, i as u32, 0, p.x, p.y + 1.0, p.z);
            }
        }
        what::TAKE => {
            // Una sola arma, e la prende solo chi ha pagato.
            if w.site.gift_by != i as u32 {
                return;
            }
            let id = w.site.gift_w;
            give(w, p, id);
            w.event(ev::TAKE, i as u32, id, p.x, p.y + 1.2, p.z);
            close_gift(w);
        }
        _ => {}
    }
}

fn rack(w: &mut World, i: usize, p: &mut Player, k: usize) {
    let id = w.map.racks[k].weapon;
    let wc = w.weapons[id as usize];
    let owned = p.weapon.iter().position(|x| *x == id);
    if owned.is_some_and(|s| p.reserve[s] >= wc.reserve as u32) {
        return;
    }
    if !pay(w, i, p, if owned.is_some() { wc.ammo_cost } else { wc.cost } as u32) {
        return;
    }
    match owned {
        Some(s) => p.reserve[s] = wc.reserve as u32,
        None => give(w, p, id),
    }
    w.event(ev::BUY, i as u32, id, p.x, p.y + 1.2, p.z);
}

/// Un'arma a caso, mai una che chi paga ha già.
fn roll(w: &mut World, p: &Player) {
    let weight = |w: &World, id: usize| if p.weapon.contains(&(id as u32)) { 0.0 } else { w.weapons[id].gift };
    let total: f32 = (1..MAX_WEAPONS).map(|id| weight(w, id)).sum();
    let mut left = w.rand() * total;
    for id in 1..MAX_WEAPONS {
        let g = weight(w, id);
        if g > 0.0 {
            w.site.gift_w = id as u32;
            left -= g;
            if left < 0.0 {
                break;
            }
        }
    }
}

fn close_gift(w: &mut World) {
    (w.site.gift_state, w.site.gift_w) = (0, 0);
}

/// Chi ha pagato lascia la partita: chi prende il suo posto non trova un'arma già pronta.
pub fn left(w: &mut World, i: usize) {
    if w.site.gift_state != 0 && w.site.gift_by == i as u32 {
        close_gift(w);
    }
}

// ---- Batteria ----

fn lit(w: &World, q: &Point) -> bool {
    w.site.lit >> w.map.rooms[q.room as usize].zone & 1 != 0
}

fn capacity(w: &World) -> u32 {
    if w.site.storm == 2 { w.cfg.lit_storm as u32 } else { w.cfg.lit_max as u32 }
}

fn power(w: &mut World, zone: u32, on: bool, by: u32) {
    let s = &mut w.site;
    if on {
        s.lit |= 1 << zone;
        s.lit_at[zone as usize] = w.m.tick;
    } else {
        s.lit &= !(1 << zone);
    }
    w.event(ev::POWER, zone, on as u32 | by << 1, 0.0, 0.0, 0.0);
}

/// Troppe zone accese: si spegne quella accesa da più tempo.
fn shed(w: &mut World) {
    while w.site.lit.count_ones() > capacity(w) {
        let old = (0..MAX_ZONES as u32).filter(|z| w.site.lit >> z & 1 != 0).min_by_key(|z| w.site.lit_at[*z as usize]);
        let Some(z) = old else { return };
        power(w, z, false, 255);
    }
}

fn flip(w: &mut World, i: usize, p: &mut Player, zone: u32) {
    if zone >= 2 && w.site.inverter == 0 {
        refuse(w, i, p, why::NO_INVERTER);
    } else if w.site.grid == 0 {
        refuse(w, i, p, why::NO_GRID);
    } else if w.site.switch_t[zone as usize] > 0.0 {
        refuse(w, i, p, why::WAIT);
    } else {
        w.site.switch_t[zone as usize] = w.cfg.switch_wait;
        let on = w.site.lit >> zone & 1 == 0;
        power(w, zone, on, i as u32);
        shed(w);
    }
}

// ---- Trappole ----

fn in_room(m: &Map, room: u32, x: f32, z: f32, floor: u32) -> bool {
    let r = &m.rooms[room as usize];
    floor == r.floor && x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2
}

fn spring(w: &mut World, t: usize, q: &Point, by: usize) {
    w.site.trap_t[t] = w.cfg.trap_secs[t];
    w.site.trap_wait[t] = w.cfg.trap_secs[t] + w.cfg.trap_wait;
    w.event(ev::TRAP, t as u32, by as u32, q.x, q.floor as f32 * FLOOR + 1.4, q.z);
    match t {
        trap::TREE => {
            for e in 0..MAX_ENEMIES {
                if w.en.state[e] >= st::CHASE && in_room(&w.map, q.room, w.en.x[e], w.en.z[e], w.en.floor[e]) {
                    w.en.stagger[e] = w.en.stagger[e].max(w.cfg.trap_secs[t]);
                }
            }
        }
        trap::SHUTTER => refresh_gates(w),
        _ => {}
    }
}

pub fn mult(w: &World) -> u32 {
    if w.site.double_pts != 0 { 2 } else { 1 }
}

pub fn maybe_drop(w: &mut World, x: f32, y: f32, z: f32, floor: u32, was_state: u32) {
    if w.m.authority == 0
        || w.m.phase != phase::WAVE
        || was_state < st::CHASE
        || w.site.drops_wave >= 3
        || zone_at(&w.map, x, z, floor).is_none()
    {
        return;
    }
    let Some(slot) = (0..MAX_DROPS).find(|&k| w.site.drops[k][3] <= 0.0) else {
        return;
    };
    if w.rand() >= 0.05 {
        return;
    }
    let active_mask: u32 = w.site.drops.iter().filter(|d| d[3] > 0.0).fold(0, |acc, d| acc | (1 << d[4] as u32));
    let mut all = [0u32; 3];
    let mut all_n = 0usize;
    let mut fresh = [0u32; 3];
    let mut fresh_n = 0usize;
    for k in [drop::INSTA, drop::AMMO, drop::DOUBLE] {
        if k == drop::DOUBLE && w.site.double_pts != 0 {
            continue;
        }
        all[all_n] = k;
        all_n += 1;
        if active_mask >> k & 1 == 0 {
            fresh[fresh_n] = k;
            fresh_n += 1;
        }
    }
    let (pool, pool_n) = if fresh_n > 0 { (fresh, fresh_n) } else { (all, all_n) };
    if pool_n == 0 {
        return;
    }
    let kind = pool[(w.rand() * pool_n as f32).min(pool_n as f32 - 1.0) as usize];
    w.site.drops[slot] = [x, y, z, 25.0, kind as f32];
    w.site.drops_wave += 1;
    w.event(ev::DROP_SPAWN, kind, 0, x, y + 0.8, z);
}

fn apply_drop(w: &mut World, by: usize, kind: u32, x: f32, y: f32, z: f32) {
    match kind {
        drop::INSTA => w.site.insta_t = 30.0,
        drop::AMMO => {
            let max_g = w.cfg.grenade_max as u32;
            for k in 0..MAX_PLAYERS {
                if w.joined[k] == 0 || w.players[k].alive == life::DEAD {
                    continue;
                }
                for s in 0..2 {
                    let wid = w.players[k].weapon[s];
                    if wid != 0 {
                        let wc = w.weapons[wid as usize];
                        w.players[k].mag[s] = wc.mag as u32;
                        w.players[k].reserve[s] = wc.reserve as u32;
                    }
                }
                w.players[k].reload = 0.0;
                w.players[k].charge = 0.0;
                w.players[k].grenades = max_g;
            }
        }
        drop::DOUBLE => w.site.double_pts = 1,
        _ => return,
    }
    w.event(ev::DROP_TAKE, by as u32, kind, x, y + 0.8, z);
}

// ---- Tempo che passa ----

pub fn tick(w: &mut World) {
    w.site.insta_t = (w.site.insta_t - DT).max(0.0);
    for k in 0..MAX_DROPS {
        if w.site.drops[k][3] <= 0.0 {
            continue;
        }
        w.site.drops[k][3] -= DT;
        if w.site.drops[k][3] <= 0.0 {
            w.site.drops[k] = [0.0; 5];
            continue;
        }
        let d = w.site.drops[k];
        if let Some(by) = (0..MAX_PLAYERS).find(|&i| {
            let p = &w.players[i];
            p.alive == life::UP && (p.y - d[1]).abs() < SAME && (p.x - d[0]).hypot(p.z - d[2]) < 1.35
        }) {
            w.site.drops[k] = [0.0; 5];
            apply_drop(w, by, d[4] as u32, d[0], d[1], d[2]);
        }
    }
    for t in w.site.switch_t.iter_mut().chain(&mut w.site.trap_wait) {
        *t = (*t - DT).max(0.0);
    }
    for t in 0..3 {
        if w.site.trap_t[t] > 0.0 {
            w.site.trap_t[t] = (w.site.trap_t[t] - DT).max(0.0);
            if w.site.trap_t[t] == 0.0 && t == trap::SHUTTER {
                refresh_gates(w);
            }
        }
    }
    if w.site.trap_t[trap::LIGHTS] > 0.0
        && let Some(q) = w.map.points[..w.map.n_points as usize].iter().find(|q| q.kind == kind::TRAP && q.arg as usize == trap::LIGHTS).copied()
    {
        for e in 0..MAX_ENEMIES {
            if w.en.state[e] >= st::CHASE && in_room(&w.map, q.room, w.en.x[e], w.en.z[e], w.en.floor[e]) {
                w.en.stagger[e] = w.en.stagger[e].max(0.25);
            }
        }
    }
    if w.site.gift_state != 0 {
        w.site.gift_t -= DT;
        if w.site.gift_t <= 0.0 {
            if w.site.gift_state == 1 {
                w.site.gift_state = 2;
                w.site.gift_t = w.cfg.gift_wait;
            } else {
                close_gift(w);
            }
        }
    }
    if w.site.storm == 1 && w.m.phase == phase::WAVE {
        w.site.storm_t -= DT;
        if w.site.storm_t <= 0.0 {
            w.site.storm = 2;
            w.event(ev::STORM, 1, 0, 0.0, 0.0, 0.0);
            shed(w);
        }
    }
    if w.m.tick.is_multiple_of(30) {
        check_stairs(w, 0);
    }
}

/// Finita un'ondata: la tempesta passa, o si annuncia quella che viene.
pub fn wave_cleared(w: &mut World) {
    w.site.double_pts = 0;
    if w.site.storm == 2 {
        w.site.storm = 0;
        w.event(ev::STORM, 2, 0, 0.0, 0.0, 0.0);
    }
    if w.site.grid != 0 && (w.m.wave + 1).is_multiple_of(w.cfg.storm_every as u32) {
        w.site.storm = 1;
        w.site.storm_t = w.cfg.storm_late;
        w.event(ev::STORM, 0, 0, 0.0, 0.0, 0.0);
    }
}

pub fn wave_begun(w: &mut World) {
    w.site.double_pts = 0;
    w.site.drops_wave = 0;
    refresh_gates(w);
}

/// Peso di un ingresso: il calore delle zone accese attira.
pub fn pull(w: &World, o: &Opening) -> f32 {
    if w.site.lit >> o.zone & 1 != 0 { w.cfg.lit_pull } else { 1.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wall(x1: f32, z1: f32, x2: f32, z2: f32, y1: f32, y2: f32, tag: u32) -> MBox {
        MBox { x1, z1, x2, z2, y1, y2, flags: MOVE | BULLET, full: MOVE | BULLET, tag }
    }

    /// La stanza delle altre prove con un piano sopra: scala sbarrata, vuoto a nord-ovest, un salto.
    fn two_floors() -> Box<World> {
        let mut w = crate::tests::test_world();
        w.map.stairs = Stairs { x1: 15.0, z1: 16.0, x2: 19.9, z2: 19.9, mid: 18.0, top: 18.0 };
        w.map.hole = [10.1, 10.1, 14.0, 14.0];
        w.map.jump = [14.3, 12.0, 12.9, 12.0]; // sul bordo, come nella mappa vera
        let more = [
            wall(15.0, 17.9, 18.0, 18.1, 0.0, 5.05, 0),
            wall(14.93, 16.0, 15.07, 18.1, 0.0, 3.9, 0),
            wall(14.96, 17.9, 15.04, 19.9, 4.0, 5.05, 0),
            wall(9.9, 9.9, 20.1, 10.1, 4.0, 8.0, 0),
            wall(9.9, 19.9, 20.1, 20.1, 4.0, 8.0, 0),
            wall(9.9, 10.0, 10.1, 20.0, 4.0, 8.0, 0),
            wall(19.9, 10.0, 20.1, 20.0, 4.0, 8.0, 0),
            wall(13.96, 10.0, 14.04, 11.2, 4.0, 5.05, 0),
            wall(13.96, 12.8, 14.04, 14.0, 4.0, 5.05, 0),
            wall(10.0, 13.96, 14.0, 14.04, 4.0, 5.05, 0),
            wall(15.0, 18.1, 15.9, 19.9, 0.0, 2.6, 1),
        ];
        let n = w.map.n_boxes as usize;
        w.map.boxes[n..n + more.len()].copy_from_slice(&more);
        w.map.n_boxes += more.len() as u32;
        w.map.n_move = w.map.n_boxes;
        w.map.rooms[1] = Room { x1: 10.0, z1: 14.0, x2: 20.0, z2: 20.0, floor: 1, zone: 1 };
        w.map.rooms[2] = Room { x1: 14.0, z1: 10.0, x2: 20.0, z2: 14.0, floor: 1, zone: 1 };
        w.map.n_rooms = 3;
        w.map.gates[0] = Gate { x1: 15.0, z1: 18.1, x2: 15.9, z2: 19.9, floor: 0, za: 0, zb: 1, wave: 0, buy: 2, shutter: 0 };
        w.map.n_gates = 1;
        w.map.zone_cost[1] = 1000.0;
        w.map.n_racks = 0;
        for (k, (kind, arg)) in [(kind::MAIN, 0), (kind::SWITCH, 0), (kind::SWITCH, 1), (kind::BADGE, 1), (kind::TRAP, 1)].into_iter().enumerate() {
            w.map.points[k] = Point { x: 10.2, z: 10.5 + k as f32 * 1.6, floor: 0, kind, arg, room: 0 };
        }
        w.map.n_points = 5;
        w.map.gifts[0] = GiftSpot { x: 19.8, z: 12.0, nx: -1.0, nz: 0.0, floor: 0, zone: 0 };
        w.map.n_gifts = 1;
        w.nav.build(&w.map);
        w.site.gates = 1; // `reset` lo richiude
        reset(&mut w);
        enemy::join(&mut w, 0);
        enemy::start_match(&mut w, 1);
        w.event_n = 0;
        w
    }

    /// Porta il giocatore davanti a un punto e preme «usa».
    fn press(w: &mut World, x: f32, z: f32, yaw: f32) {
        let p = &mut w.players[0];
        (p.x, p.z, p.prev) = (x, z, 0);
        w.cmd[0] = Cmd { buttons: btn::USE, yaw: (yaw.rem_euclid(TAU) / TAU * 65536.0) as u32 & 0xffff, pitch: 0, view: w.m.tick * 16 };
        player::step(w, 0);
    }
    fn point(w: &mut World, k: usize) {
        press(w, 10.9, 10.5 + k as f32 * 1.6, TAU / 4.0);
    }
    fn seen(w: &mut World, kind: u32) -> usize {
        let n = w.events[..w.event_n as usize].iter().filter(|e| e.kind == kind).count();
        w.event_n = 0;
        n
    }
    fn wait(w: &mut World, secs: f32) {
        for _ in 0..(secs / DT) as u32 {
            tick(w);
            w.m.tick += 1;
        }
    }

    #[test]
    fn the_stairs_open_in_instalments_and_scale_with_the_team() {
        let mut w = two_floors();
        assert_eq!(w.site.due, 1500, "1000 più 500 a testa");
        enemy::join(&mut w, 1);
        check_stairs(&mut w, 0);
        assert_eq!(w.site.due, 2000);
        enemy::leave(&mut w, 1);
        w.players[0].kwh = 1400;
        for _ in 0..7 {
            press(&mut w, 14.4, 19.0, -TAU / 4.0);
        }
        assert_eq!((w.players[0].kwh, w.site.paid, w.site.zones), (150, 1250, 1), "sotto i 250 non si versa");
        w.players[0].kwh = 250;
        press(&mut w, 14.4, 19.0, -TAU / 4.0);
        assert_eq!((w.site.zones, w.site.gates, w.site.due), (3, 1, 0));
        assert_eq!(w.stats[0].spent, 1500);
        assert_eq!(seen(&mut w, ev::OPEN), 1);
    }

    /// Un passo con i tasti dati, guardando a est, ovest, nord o sud.
    fn hold(w: &mut World, buttons: u32, yaw: f32) {
        w.cmd[0] = Cmd { buttons, yaw: (yaw.rem_euclid(TAU) / TAU * 65536.0) as u32 & 0xffff, pitch: 0, view: w.m.tick * 16 };
        player::step(w, 0);
    }

    #[test]
    fn a_leap_off_the_balcony_can_turn_back_but_never_through_the_slab() {
        const WEST: f32 = TAU / 4.0;
        // Salta oltre il bordo e torna subito indietro: si posa di nuovo di sopra.
        let mut w = two_floors();
        let at = |w: &mut World, x: f32| {
            let p = &mut w.players[0];
            (p.x, p.z, p.y, p.floor, p.vx, p.vz, p.air, p.prev, p.stamina) = (x, 12.0, FLOOR, 1, 0.0, 0.0, 0, 0, 1.0);
        };
        at(&mut w, 14.05);
        hold(&mut w, btn::JUMP | btn::FWD, WEST);
        let mut out = false;
        for _ in 0..60 {
            let b = if w.players[0].x < 13.95 { btn::BACK } else if out { btn::BACK } else { btn::FWD };
            out |= w.players[0].x < 13.95;
            hold(&mut w, b, WEST);
        }
        assert!(out, "deve aver superato il bordo");
        assert_eq!((w.players[0].floor, w.players[0].y, w.players[0].air), (1, FLOOR, 0));

        // Chi si gira troppo tardi scende: finché la testa è all'altezza del solaio non ci passa attraverso.
        at(&mut w, 14.3);
        w.players[0].vx = -4.2;
        for _ in 0..30 {
            hold(&mut w, btn::FWD, WEST);
        }
        assert!(w.players[0].y < FLOOR - 0.35 && w.players[0].floor == 0);
        while w.players[0].air != 0 {
            hold(&mut w, btn::BACK | btn::JUMP, WEST);
            let p = &w.players[0];
            assert!(p.x < 14.0 || p.y <= FLOOR - 1.9 || p.y > FLOOR - EDGE, "dentro il solaio a {} m", p.y);
        }
        assert_eq!((w.players[0].floor, w.players[0].y), (0, 0.0));
    }

    #[test]
    fn nobody_jumps_over_railings_or_the_blocked_stairs() {
        let mut w = two_floors();
        for turn in 0..16 {
            let yaw = turn as f32 / 16.0 * TAU;
            for (x, z, floor) in [(14.8, 10.6, 1), (12.0, 14.6, 1), (14.4, 19.0, 0)] {
                let p = &mut w.players[0];
                (p.x, p.z, p.floor, p.y, p.vx, p.vz, p.air) = (x, z, floor, floor as f32 * FLOOR, 0.0, 0.0, 0);
                for t in 0..90 {
                    w.players[0].stamina = 1.0;
                    hold(&mut w, btn::FWD | btn::SPRINT | if t % 2 == 0 { btn::JUMP } else { 0 }, yaw);
                    let p = &w.players[0];
                    if floor == 1 && p.floor == 0 && !on_stairs(&w.map, p.x, p.z) {
                        assert!(p.z > 11.1 && p.z < 12.9, "oltre la ringhiera a {}, {}", p.x, p.z);
                        break; // dal varco si può scendere
                    }
                    assert!(floor == 1 || !on_stairs(&w.map, p.x, p.z), "sulla scala ancora sbarrata");
                }
            }
        }
    }

    #[test]
    fn openings_wake_with_their_zone_on_server_and_client() {
        let mut w = two_floors();
        w.map.open[1] = Opening { x: 18.0, z: 12.0, nx: 0.0, nz: 0.0, half: 0.7, active: 0, zone: 1, sky: 1, portone: 0 };
        w.map.n_open = w.map.n_open.max(2);
        let gates = w.site.gates;
        sync(&mut w, gates, u32::MAX);
        assert_eq!(w.map.open[1].active, 0, "zona chiusa: da lì non entra nessuno");
        w.site.zones = 3; // il client copia lo stato, poi chiama sync
        sync(&mut w, gates, u32::MAX);
        assert_eq!(w.map.open[1].active, 1);
        reset(&mut w);
        assert_eq!(w.map.open[1].active, 0, "una partita nuova riparte chiusa");
        open_zones(&mut w, 3, 3);
        assert_eq!((w.map.open[1].active, w.site.gates), (1, 1));
    }

    #[test]
    fn the_flow_field_climbs_the_stairs_and_jumps_down() {
        let mut w = two_floors();
        w.nav.flood(0, 18.0, 12.0, 1);
        assert_eq!(w.nav.cost(0, 11.0, 18.0, 0), nav::FAR, "la scala è sbarrata");
        w.site.paid = 9999;
        check_stairs(&mut w, 0);
        let walk = |w: &mut World, from: (f32, f32, u32), to: (f32, f32, u32)| {
            w.nav.flood(0, to.0, to.1, to.2);
            let (mut x, mut z, mut floor) = from;
            let (mut y, mut vy) = (ground(&w.map, x, z, floor), 0.0);
            for n in 0..1500 {
                let (dx, dz) = w.nav.dir(0, x, z, floor);
                x += dx * 0.05;
                z += dz * 0.05;
                player::collide(&w.map, &mut x, &mut z, y, y, 0.27, true);
                settle(&w.map, x, z, &mut floor, &mut y, &mut vy);
                if floor == to.2 && (x - to.0).hypot(z - to.1) < 0.7 {
                    return n;
                }
            }
            panic!("fermo a {x}, {y}, {z}");
        };
        let up = walk(&mut w, (11.0, 18.0, 0), (18.0, 12.0, 1));
        let down = walk(&mut w, (18.0, 12.0, 1), (11.5, 12.0, 0));
        assert!(down < up, "saltare è più breve: {down} contro {up}");
    }

    #[test]
    fn nobody_is_hit_through_the_floor() {
        let mut w = two_floors();
        w.map.boxes[w.map.n_boxes as usize] = MBox { flags: BULLET, full: BULLET, ..wall(14.0, 10.0, 20.0, 14.0, 3.85, 4.0, 0) };
        w.map.n_boxes += 1;
        w.en.state[0] = st::CHASE;
        (w.en.x[0], w.en.z[0], w.en.y[0], w.en.floor[0], w.en.hp[0]) = (17.0, 12.0, 4.0, 1, 90.0);
        enemy::remember(&mut w);
        (w.players[0].x, w.players[0].z) = (17.0, 13.5);
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: 11000, view: w.m.tick * 16 };
        player::step(&mut w, 0);
        assert_eq!(w.shots[0].kind, 1);
        w.m.phase = phase::WAVE;
        w.m.spawn_t = 1e9;
        for _ in 0..120 {
            w.en.x[0] = 17.0;
            w.en.z[0] = 13.0;
            enemy::tick(&mut w);
        }
        assert_eq!(w.players[0].hp, 100.0, "un colpo non attraversa il solaio");
    }

    #[test]
    fn the_battery_holds_three_zones_and_two_in_a_storm() {
        let mut w = two_floors();
        point(&mut w, 2);
        assert_eq!((seen(&mut w, ev::REFUSE), w.site.lit), (1, 1), "prima serve il quadro generale");

        // Il quadro e le zone dalla 2 in su aspettano l'inverter, che accende da solo la zona 1.
        let refused = |w: &mut World| {
            let why: Vec<u32> = w.events[..w.event_n as usize].iter().filter(|e| e.kind == ev::REFUSE).map(|e| e.b).collect();
            w.event_n = 0;
            why
        };
        point(&mut w, 0);
        assert_eq!((w.site.grid, refused(&mut w)), (0, vec![why::NO_INVERTER]), "il quadro non parte senza inverter");
        let mut p = w.players[0];
        flip(&mut w, 0, &mut p, 2);
        assert_eq!((w.site.lit, refused(&mut w)), (1, vec![why::NO_INVERTER]));
        w.map.points[5] = Point { x: 12.0, z: 19.8, floor: 0, kind: kind::INVERTER, arg: 0, room: 0 };
        w.map.n_points = 6;
        press(&mut w, 12.0, 19.1, TAU / 2.0);
        assert_eq!((w.site.inverter, w.site.lit, seen(&mut w, ev::INVERTER)), (1, 3, 1));

        point(&mut w, 0);
        assert_eq!((w.site.grid, seen(&mut w, ev::GRID)), (1, 1));
        point(&mut w, 2);
        assert_eq!(w.site.lit, 1, "l'interruttore spegne la zona accesa dall'inverter");
        w.event_n = 0;
        point(&mut w, 2);
        assert_eq!((w.site.lit, refused(&mut w)), (1, vec![why::WAIT]), "venti secondi tra un cambio e l'altro");
        wait(&mut w, 20.1);
        point(&mut w, 2);
        assert_eq!(w.site.lit, 3);
        w.m.tick += 1;
        power(&mut w, 4, true, 0);
        w.m.tick += 1;
        power(&mut w, 5, true, 0);
        shed(&mut w);
        assert_eq!(w.site.lit, 0b110010, "si spegne la più vecchia");
        w.m.wave = 3;
        wave_cleared(&mut w);
        assert_eq!(w.site.storm, 1);
        w.m.phase = phase::WAVE;
        wait(&mut w, 8.1);
        assert_eq!((w.site.storm, w.site.lit.count_ones()), (2, 2));
        w.m.wave = 4;
        wave_cleared(&mut w);
        assert_eq!(w.site.storm, 0);
    }

    #[test]
    fn the_gift_holds_one_weapon_and_only_for_who_paid() {
        let mut w = two_floors();
        for id in 2..6 {
            w.weapons[id] = Weapon { gift: 1.0, ..w.weapons[1] };
        }
        w.weapons[1].gift = 0.0;
        enemy::join(&mut w, 1);
        w.players[0].kwh = 1000;
        press(&mut w, 18.6, 12.0, -TAU / 4.0);
        let id = w.site.gift_w;
        assert_eq!((w.players[0].kwh, w.site.gift_state), (100, 1));
        assert!(id > 1, "mai l'arma che si ha già: {id}");
        let mut mate = w.players[1];
        (mate.x, mate.z, mate.yaw, mate.kwh) = (18.6, 12.0, 49152, 5000);
        for _ in 0..2 {
            activate(&mut w, 1, &mut mate); // mentre si apre, e poi a pacco aperto
            assert_eq!((mate.weapon, mate.kwh), ([1, 0], 5000), "un collega non prende né paga");
            wait(&mut w, 1.6);
        }
        assert_eq!((w.site.gift_state, w.site.gift_w), (2, id));
        press(&mut w, 18.6, 12.0, -TAU / 4.0);
        assert_eq!((w.players[0].weapon, w.site.gift_state, w.site.gift_w), ([1, id], 0, 0), "una sola arma, poi si richiude");
        assert_eq!(seen(&mut w, ev::TAKE), 1);

        // Nessuno la prende: dopo l'attesa si richiude senza passare agli altri.
        w.players[0].kwh = 900;
        press(&mut w, 18.6, 12.0, -TAU / 4.0);
        assert!(w.site.gift_w != 0 && !w.players[0].weapon.contains(&w.site.gift_w));
        wait(&mut w, 1.6 + 10.1);
        assert_eq!((w.site.gift_state, w.site.gift_w), (0, 0));

        // Chi ha pagato se ne va: l'arma non resta per chi occupa il suo posto.
        activate(&mut w, 1, &mut mate);
        assert_eq!((w.site.gift_state, w.site.gift_by), (1, 1));
        enemy::leave(&mut w, 1);
        assert_eq!((w.site.gift_state, w.site.gift_w), (0, 0));
    }

    /// Mette una macchina al posto del primo punto e la usa.
    fn machine_at(w: &mut World, k: u32) {
        w.map.points[0] = Point { x: 10.2, z: 10.5, floor: 0, kind: kind::MACHINE, arg: k, room: 0 };
        point(w, 0);
    }

    #[test]
    fn machines_cost_a_lot_and_double_what_they_say() {
        let mut w = two_floors();
        w.site.lit = 0; // al buio funzionano lo stesso
        w.players[0].kwh = 2499;
        machine_at(&mut w, perk::RELOAD);
        assert_eq!((w.players[0].perks, seen(&mut w, ev::DENY)), (0, 1), "non bastano");

        w.players[0].kwh = 20_000;
        for (k, left) in [(perk::RELOAD, 17_500), (perk::SPEED, 14_500), (perk::RATE, 10_500), (perk::HEALTH, 7000)] {
            for _ in 0..2 {
                machine_at(&mut w, k);
                assert_eq!(w.players[0].kwh, left, "macchina {k}: si paga una volta sola");
            }
            assert_eq!(seen(&mut w, ev::PERK), 1);
        }

        // Salute: piena subito, e anche le cure arrivano fino al doppio.
        assert_eq!(w.players[0].hp, 200.0);
        w.players[0].hp = 150.0;
        for _ in 0..60 * 8 {
            enemy::tick(&mut w);
        }
        assert_eq!(w.players[0].hp, 200.0);

        // Velocità: il doppio della camminata.
        (w.players[0].x, w.players[0].z) = (12.0, 13.2);
        w.cmd[0] = Cmd { buttons: btn::FWD, yaw: 49152, pitch: 0, view: w.m.tick * 16 };
        for _ in 0..30 {
            player::step(&mut w, 0);
        }
        assert!((w.players[0].vx.hypot(w.players[0].vz) - 8.4).abs() < 0.05, "{} {}", w.players[0].vx, w.players[0].vz);

        // Cadenza e ricarica: metà del tempo, contato in tick.
        let shots_in = |w: &mut World, n: u32| {
            w.weapons[1].auto = 1.0;
            (w.players[0].mag[0], w.players[0].cooldown, w.players[0].reload) = (500, 0.0, 0.0);
            let from = w.players[0].shots;
            for _ in 0..n {
                w.cmd[0].buttons = btn::FIRE;
                player::step(w, 0);
            }
            w.players[0].shots - from
        };
        w.weapons[1].gap = 0.078; // 5 tick: il doppio vuole pause di 2 e di 3
        assert_eq!(shots_in(&mut w, 200), 80);
        w.players[0].perks &= !(1 << perk::RATE);
        assert_eq!(shots_in(&mut w, 200), 40);
        (w.players[0].mag[0], w.players[0].cooldown, w.cmd[0].buttons) = (0, 0.0, 0);
        player::step(&mut w, 0);
        assert!((w.players[0].reload - 0.65).abs() < 1e-4, "{}", w.players[0].reload);

        // Si resta potenziati anche dopo essere stati a terra, ma non dopo essere rimasti fuori.
        w.players[0].alive = life::DOWN;
        enemy::rise(&mut w, 0, 1);
        assert_ne!(w.players[0].perks, 0);
        enemy::join(&mut w, 0);
        assert_eq!((w.players[0].perks, w.players[0].hp), (0, 100.0));
    }

    #[test]
    fn the_last_machine_upgrades_only_the_weapon_in_hand() {
        let mut w = two_floors();
        let p = &mut w.players[0];
        (p.kwh, p.weapon, p.mag, p.reserve, p.slot) = (20_000, [1, 2], [3, 2], [10, 5], 0);
        machine_at(&mut w, perk::POWER);
        let p = w.players[0];
        assert_eq!((p.kwh, p.power, p.mag, p.reserve), (15_000, [1, 0], [10, 2], [90, 5]));
        machine_at(&mut w, perk::POWER);
        assert_eq!(w.players[0].kwh, 15_000, "potenziata e piena: niente da vendere");
        w.players[0].reserve[0] = 1;
        machine_at(&mut w, perk::POWER);
        assert_eq!((w.players[0].kwh, w.players[0].reserve[0]), (10_000, 90), "da scarica la riempie di nuovo");

        // Il colpo fa il doppio, e un'arma nuova al suo posto torna normale.
        let hit = |w: &mut World| {
            w.en.state[0] = st::CHASE;
            (w.en.x[0], w.en.z[0], w.en.y[0], w.en.hp[0], w.en.max[0]) = (12.0, 11.4, 0.0, 5000.0, 5000.0);
            for h in 0..HISTORY {
                (w.hist[h].x[0], w.hist[h].z[0], w.hist[h].y[0], w.hist[h].state[0]) = (12.0, 11.4, 0.0, st::CHASE);
            }
            let p = &mut w.players[0];
            (p.x, p.z, p.swap, p.cooldown, p.prev, p.bloom) = (12.0, 13.2, 0.0, 0.0, 0, 0.0);
            w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: -3000, view: w.m.tick * 16 };
            player::step(w, 0);
            5000.0 - w.en.hp[0]
        };
        assert_eq!(hit(&mut w), 60.0);
        w.players[0].power = [0, 0];
        assert_eq!(hit(&mut w), 30.0);
        w.players[0].power = [1, 1];
        let mut p = w.players[0];
        give(&w, &mut p, 3);
        assert_eq!(p.power, [0, 1]);
    }

    #[test]
    fn badges_need_power_and_a_fall_costs_only_the_last() {
        let mut w = two_floors();
        w.players[0].kwh = 5000;
        w.site.lit = 0;
        point(&mut w, 3);
        assert_eq!((w.players[0].badges, seen(&mut w, ev::REFUSE)), ([0; 3], 1));
        w.site.lit = 1;
        point(&mut w, 3);
        assert_eq!((w.players[0].badges, w.players[0].kwh), ([1, 0, 0], 3000));
        point(&mut w, 3);
        assert_eq!(w.players[0].kwh, 3000, "non si paga due volte");
        w.players[0].badges = [1, 2, 0];
        (w.players[0].hp, w.players[0].safe) = (1.0, 0.0);
        w.m.phase = phase::WAVE;
        w.m.spawn_t = 1e9;
        w.m.to_spawn = 5;
        (w.players[0].x, w.players[0].z) = (17.0, 13.0);
        w.en.state[0] = st::CHASE;
        (w.en.x[0], w.en.z[0], w.en.hp[0], w.en.target[0]) = (17.0, 12.0, 90.0, 0);
        for _ in 0..120 {
            enemy::tick(&mut w);
        }
        assert_eq!((w.players[0].alive, w.players[0].badges), (life::DOWN, [1, 0, 0]));
    }

    #[test]
    fn the_tree_stuns_and_must_recharge() {
        let mut w = two_floors();
        w.players[0].kwh = 2000;
        w.en.state[0] = st::CHASE;
        (w.en.x[0], w.en.z[0], w.en.hp[0]) = (17.0, 14.0, 90.0);
        point(&mut w, 4);
        assert_eq!((w.en.stagger[0], w.players[0].kwh), (6.0, 1200));
        point(&mut w, 4);
        assert_eq!((w.players[0].kwh, seen(&mut w, ev::REFUSE)), (1200, 1), "deve ricaricarsi");
    }

    #[test]
    fn a_piercing_shot_goes_through_and_a_burst_fires_three() {
        let mut w = two_floors();
        w.weapons[1].pierce = 3.0;
        for (e, z) in [14.0f32, 13.0, 12.0, 11.0].into_iter().enumerate() {
            w.en.state[e] = st::CHASE;
            (w.en.x[e], w.en.z[e], w.en.hp[e], w.en.max[e]) = (17.0, z, 90.0, 90.0);
        }
        enemy::remember(&mut w);
        (w.players[0].x, w.players[0].z) = (17.0, 15.5);
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: -1100, view: w.m.tick * 16 };
        player::step(&mut w, 0);
        let hurt = (0..4).filter(|e| w.en.hp[*e] < 90.0).count();
        assert_eq!(hurt, 3);
        w.weapons[1].burst = 3.0;
        w.weapons[1].burst_gap = 0.06;
        w.players[0].mag[0] = 10;
        w.cmd[0].buttons = 0;
        for n in 0..60 {
            w.cmd[0].buttons = if n == 20 { btn::FIRE } else { 0 };
            player::step(&mut w, 0);
        }
        assert_eq!(w.players[0].mag[0], 7);
    }

    #[test]
    fn drops_insta_ammo_double_and_despawn_work() {
        let mut w = two_floors();
        enemy::join(&mut w, 1);
        w.players[1].alive = life::UP;
        w.m.phase = phase::WAVE;
        w.m.wave = 1;
        (w.players[0].x, w.players[0].z) = (17.0, 15.5); // la partenza qui cade dentro il muro della scala

        // Insta-Kill: 30s, uccide un nemico da 1000 HP con un solo colpo di pistola.
        w.site.drops[0] = [w.players[0].x, w.players[0].y, w.players[0].z, 25.0, drop::INSTA as f32];
        tick(&mut w);
        assert!(w.site.insta_t > 29.9 && w.site.drops[0][3] == 0.0);
        w.en.state[0] = st::CHASE;
        (w.en.x[0], w.en.y[0], w.en.z[0], w.en.hp[0], w.en.max[0]) = (w.players[0].x, w.players[0].y, w.players[0].z - 2.0, 1000.0, 1000.0);
        enemy::remember(&mut w);
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: 0, view: w.m.tick * 16 };
        player::step(&mut w, 0);
        assert_eq!(w.en.state[0], st::FREE);

        // Max Ammo: riempie caricatore, riserva, granate e annulla ricarica per tutta la squadra.
        for k in 0..2 {
            w.players[k].mag[0] = 1;
            w.players[k].reserve[0] = 0;
            w.players[k].reload = 1.0;
            w.players[k].grenades = 0;
        }
        w.site.drops[1] = [w.players[0].x, w.players[0].y, w.players[0].z, 25.0, drop::AMMO as f32];
        tick(&mut w);
        for k in 0..2 {
            assert_eq!(w.players[k].mag[0], 10);
            assert_eq!(w.players[k].reserve[0], 90);
            assert_eq!(w.players[k].reload, 0.0);
            assert_eq!(w.players[k].grenades, 4);
        }

        // Double Points: raddoppia kWh per l'ondata e si azzera a fine ondata.
        w.site.insta_t = 0.0;
        w.site.drops[2] = [w.players[0].x, w.players[0].y, w.players[0].z, 25.0, drop::DOUBLE as f32];
        tick(&mut w);
        assert_eq!(w.site.double_pts, 1);
        let before = w.players[0].kwh;
        w.en.state[1] = st::CHASE;
        (w.en.x[1], w.en.y[1], w.en.z[1], w.en.hp[1], w.en.max[1]) = (w.players[0].x, w.players[0].y, w.players[0].z - 2.0, 20.0, 20.0);
        enemy::remember(&mut w);
        w.players[0].cooldown = 0.0;
        w.players[0].prev = 0;
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: -3000, view: w.m.tick * 16 };
        player::step(&mut w, 0);
        assert_eq!(w.shots[0].kind, 2, "al corpo: in testa vale di più");
        let gain = w.players[0].kwh - before;
        assert_eq!(gain, (w.cfg.k_hit + w.cfg.k_kill) as u32 * 2, "attesi punti doppi, got {gain}");
        wave_cleared(&mut w);
        assert_eq!(w.site.double_pts, 0);

        // Despawn dopo 25 s se nessuno lo raccoglie.
        w.site.drops[3] = [w.players[0].x + 5.0, w.players[0].y, w.players[0].z, 0.01, drop::INSTA as f32];
        tick(&mut w);
        assert_eq!(w.site.drops[3][3], 0.0);
    }
}
