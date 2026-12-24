//! Brinati, ondate e andamento della partita. Solo il server chiama `tick`.

use crate::*;

const BODY: f32 = 0.27;
const APART: f32 = 0.62;
/// Al massimo due per volta sugli stessi pannelli: gli altri premono dietro.
const TEARERS: usize = 2;
/// Chi entra da un lucernario resta un attimo sul bordo: il vetro scricchiola prima.
const CREAK: f32 = 0.9;
/// Nessuno compare a meno di così da un giocatore.
const UNSEEN: f32 = 8.0;

pub fn wave_count(c: &Cfg, wave: u32, players: u32) -> u32 {
    ((c.base + c.per_wave * wave as f32) * (1.0 + c.per_player * (players.max(1) - 1) as f32)).round() as u32
}

/// Tetto di Brinati vivi contemporaneamente sulla mappa: cresce con i giocatori fino a `MAX_ENEMIES` (64 in 6 giocatori).
pub fn alive_cap(players: u32) -> usize {
    (24 + 8 * (players.max(1) - 1) as usize).min(MAX_ENEMIES)
}

/// Quanti Brinati di base corrono, da 0 a 1. Hanno due sole velocità: la quota di veloci cresce uguale a ogni ondata finché lo sono tutti.
fn fast_share(c: &Cfg, wave: f32) -> f32 {
    if wave >= c.fast_wave { 1.0 } else { c.fast_share + (1.0 - c.fast_share) * (wave - 1.0) / (c.fast_wave - 1.0) }
}

pub fn wave_hp(c: &Cfg, wave: u32) -> f32 {
    let linear = (wave as f32).min(c.hp_linear);
    (c.hp0 + c.hp_step * (linear - 1.0)) * c.hp_growth.powf(wave as f32 - linear)
}

fn spawn_clear(m: &Map, x: f32, z: f32, floor: u32, r: f32) -> bool {
    if site::on_stairs(m, x, z) || site::zone_at(m, x, z, floor).is_none() {
        return false;
    }
    let y = floor as f32 * FLOOR;
    !m.boxes[..m.n_move as usize].iter().any(|b| {
        if b.flags & MOVE == 0 || b.y1 > y + 1.5 || b.y2 < y + 0.3 {
            return false;
        }
        let (dx, dz) = (x - x.clamp(b.x1, b.x2), z - z.clamp(b.z1, b.z2));
        dx * dx + dz * dz < r * r
    })
}

/// Punto casuale libero nella sede per nascere o rinascere in Deathmatch, lontano dagli altri giocatori vivi.
fn pick_dm_spawn(w: &mut World, me: usize) -> (f32, f32, u32) {
    let n = w.map.n_rooms as usize;
    if n == 0 {
        return (w.map.spawn[me][0], w.map.spawn[me][1], 0);
    }
    let pad = (w.cfg.radius + 0.25).max(0.55);
    let mut best: Option<(f32, f32, f32, u32)> = None;
    for _ in 0..28 {
        let ri = ((w.rand() * n as f32) as usize).min(n - 1);
        let rm = w.map.rooms[ri];
        let (w_r, d_r) = (rm.x2 - rm.x1, rm.z2 - rm.z1);
        let (x, z) = if w_r > pad * 2.4 && d_r > pad * 2.4 {
            (rm.x1 + pad + w.rand() * (w_r - pad * 2.0), rm.z1 + pad + w.rand() * (d_r - pad * 2.0))
        } else {
            ((rm.x1 + rm.x2) * 0.5, (rm.z1 + rm.z2) * 0.5)
        };
        if !spawn_clear(&w.map, x, z, rm.floor, pad) {
            continue;
        }
        let y = rm.floor as f32 * FLOOR;
        let mut score = 40.0f32;
        for k in 0..MAX_PLAYERS {
            if is_ally(w, me, k) || w.players[k].alive != life::UP {
                continue;
            }
            let q = w.players[k];
            let mut dist = (x - q.x).hypot(z - q.z) + if q.floor != rm.floor { 8.0 } else { 0.0 };
            if q.floor == rm.floor && dist < 24.0 {
                let (dx, dy, dz) = (q.x - x, q.y - y, q.z - z);
                let l = (dx * dx + dy * dy + dz * dz).sqrt().max(0.05);
                if ray::map(&w.map, [x, y + EYE, z], [dx / l, dy / l, dz / l], l) >= l {
                    dist -= 10.0;
                }
            }
            score = score.min(dist);
        }
        // Evita di nascere dentro una trappola attiva (Luminarie o Albero).
        for t in [site::trap::LIGHTS, site::trap::TREE] {
            if w.site.trap_t[t] > 0.0
                && w.map.points[..w.map.n_points as usize].iter().any(|q| q.kind == 4 && q.arg as usize == t && q.room == ri as u32)
            {
                score -= 18.0;
            }
        }
        if best.is_none_or(|b| score > b.0) {
            best = Some((score, x, z, rm.floor));
        }
    }
    best.map_or((w.map.spawn[me][0], w.map.spawn[me][1], 0), |(_, x, z, fl)| (x, z, fl))
}

fn roll_dm_primary(w: &mut World) -> u32 {
    let mut pool = [0u32; 3];
    let mut n = 0usize;
    for id in [2u32, 3, 4] {
        if w.weapons[id as usize].mag > 0.0 {
            pool[n] = id;
            n += 1;
        }
    }
    if n == 0 {
        1
    } else {
        pool[((w.rand() * n as f32) as usize).min(n - 1)]
    }
}

/// Dopo l'uccisione che completa la scala si resta in campo quest'attimo, senza più danni: serve al filmato finale.
const LADDER_HOLD: f32 = 0.8;

fn ladder_len(w: &World) -> usize {
    w.ladder.iter().position(|id| *id == 0).unwrap_or(MAX_WEAPONS)
}

/// L'arma di chi ne ha già superate `score`, anche `player::TORCH`: chi ha finito tiene l'ultima.
fn ladder_weapon(w: &World, score: u32) -> u32 {
    w.ladder[(score as usize).min(ladder_len(w).saturating_sub(1))]
}

/// Quella da tenere in mano: per la torcia nessuna, si colpisce e basta.
fn ladder_gun(w: &World, score: u32) -> u32 {
    let id = ladder_weapon(w, score);
    if id == player::TORCH { 0 } else { id }
}

fn ladder_done(w: &World) -> bool {
    let n = ladder_len(w) as u32;
    w.m.mode == mode::GUN_GAME && (0..MAX_PLAYERS).any(|i| w.joined[i] != 0 && w.players[i].score >= n)
}

/// Gioco delle armi: ogni arma vuole la sua uccisione, quindi un colpo solo non fa salire di due.
/// La torcia fa salire solo chi è al suo posto nella scala; negli altri casi fa scendere chi la subisce. Scende anche chi si elimina da solo.
fn climb_ladder(w: &mut World, attacker: usize, victim: usize, source: u32) {
    let up = attacker != victim && attacker < MAX_PLAYERS && source == ladder_weapon(w, w.players[attacker].score);
    let down = !up && (attacker == victim || source == player::TORCH);
    if !up && !down {
        return;
    }
    let who = if down { victim } else { attacker };
    let mut p = w.players[who];
    if down {
        if p.score == 0 {
            return;
        }
        p.score -= 1; // l'arma cambia quando rinasce
    } else {
        p.score += 1;
        if (p.score as usize) < ladder_len(w) {
            p.weapon = [0; 2];
            let next = ladder_gun(w, p.score);
            site::give(w, &mut p, next, 0, None);
            (p.cooldown, p.queued, p.bloom) = (0.0, 0.0, 0.0);
        }
    }
    w.players[who] = p;
    w.event(ev::LADDER, who as u32, p.score | (down as u32) << 8, p.x, p.y + 1.2, p.z);
}

fn spawn_player(w: &mut World, i: usize, fresh: bool) {
    let keep = w.players[i];
    // SAFETY: `Player` contiene solo numeri: tutti zeri è un valore valido.
    let mut p: Player = unsafe { std::mem::zeroed() };
    p.stamina = 1.0;
    p.badges = if fresh { [0; 3] } else { keep.badges };
    p.hp = site::max_hp(w, &p);
    p.alive = life::UP;
    p.shots = keep.shots;
    p.prev = keep.prev;
    p.team = keep.team;
    if mode::is_dm(w.m.mode) {
        let (sx, sz, floor) = pick_dm_spawn(w, i);
        let ladder = w.m.mode == mode::GUN_GAME;
        p.score = if fresh { 0 } else { keep.score };
        // Nel Gioco delle armi c'è solo quella della scala: il secondo posto resta vuoto.
        let (primary, second) = if ladder { (ladder_gun(w, p.score), 0) } else { (roll_dm_primary(w), 1) };
        let (wp, ws) = (w.weapons[primary as usize], w.weapons[second as usize]);
        p.x = sx;
        p.z = sz;
        p.floor = floor;
        p.y = floor as f32 * FLOOR;
        p.weapon = [primary, second];
        p.mag = [wp.mag as u32, ws.mag as u32];
        p.reserve = [wp.reserve as u32, ws.reserve as u32];
        p.slot = 0;
        p.kwh = 0;
        p.grenades = if ladder { 0 } else { w.cfg.grenade_start as u32 };
        p.life_at = w.m.tick + 1;
        w.pgen[i] = w.pgen[i].wrapping_add(1);
        w.players[i] = p;
        if !fresh {
            w.event(ev::RESPAWN, i as u32, primary, sx, p.y + 1.0, sz);
        }
        return;
    }
    let start = w.weapons[1];
    [p.x, p.z] = w.map.spawn[i];
    p.lives = if fresh { w.cfg.solo_lives as u32 } else { keep.lives };
    p.weapon = [1, 0];
    p.upgraded = [0, 0];
    p.mag = [start.mag as u32, 0];
    p.reserve = [start.reserve as u32, 0];
    p.kwh = if fresh { w.cfg.start_kwh as u32 } else { keep.kwh };
    p.grenades = if fresh { w.cfg.grenade_start as u32 } else { keep.grenades };
    p.cook = 0.0;
    p.throw_t = 0.0;
    w.players[i] = p;
}

pub fn join(w: &mut World, i: usize) {
    site::left(w, i); // il pacco aperto era di chi c'era prima in questo posto
    w.joined[i] = 1;
    // SAFETY: come sopra.
    w.stats[i] = unsafe { std::mem::zeroed() };
    if mode::is_dm(w.m.mode) {
        if w.m.rng == 0 {
            w.m.rng = (w.m.tick.wrapping_mul(0x9E37_79B1) ^ (i as u32 + 1) * 0x85EB_CA77) | 1;
        }
        spawn_player(w, i, true);
        if w.m.phase == phase::OVER {
            w.players[i].alive = life::DEAD;
        }
        return;
    }
    spawn_player(w, i, true);
    // Durante la prima ondata si entra subito: i colleghi non aprono il link tutti insieme. Poi si aspetta la prossima.
    if w.m.phase == phase::OVER || (w.m.phase == phase::WAVE && w.m.wave > 1) {
        w.players[i].alive = 0;
    }
}

pub fn leave(w: &mut World, i: usize) {
    w.joined[i] = 0;
    w.players[i].alive = 0;
    site::left(w, i);
    if w.joined.iter().all(|j| *j == 0) {
        w.m.phase = phase::IDLE;
        w.en.state = [st::FREE; MAX_ENEMIES];
    }
}

pub fn away(w: &mut World, i: usize) {
    w.joined[i] = 0;
    w.players[i].alive = life::DEAD;
}

pub fn back(w: &mut World, i: usize) {
    w.joined[i] = 1;
    let p = &mut w.players[i];
    if mode::is_dm(w.m.mode) {
        p.safe = 0.0;
        (p.help, p.help_t, p.helping, p.fix) = (0.0, 0.0, 0, 0.0);
        if p.alive == life::DEAD && p.respawn <= 0.0 && w.m.phase == phase::WAVE {
            spawn_player(w, i, false);
        }
        return;
    }
    p.safe = w.cfg.safe_secs.max(3.0); // il tempo di capire dove si è
    (p.help, p.help_t, p.helping, p.fix) = (0.0, 0.0, 0, 0.0);
    if p.alive == life::DEAD && w.m.phase == phase::PAUSE {
        spawn_player(w, i, false);
    }
}

pub fn start_match(w: &mut World, seed: u32) {
    let (tick, authority, god, cur_mode) = (w.m.tick, w.m.authority, w.m.god, w.m.mode);
    // SAFETY: `Match` contiene solo numeri.
    w.m = unsafe { std::mem::zeroed() };
    w.m.tick = tick;
    w.m.authority = authority;
    w.m.god = god;
    w.m.mode = cur_mode;
    w.m.rng = seed | 1;
    w.panels = [PANELS; MAX_OPENINGS];
    site::reset(w);
    grenade::reset(w);
    w.en.state = [st::FREE; MAX_ENEMIES];
    if mode::is_dm(cur_mode) {
        w.m.phase = phase::WAVE;
        w.m.timer = if cur_mode == mode::GUN_GAME { w.cfg.dm_ladder_secs } else { w.cfg.dm_duration };
        for i in 0..MAX_PLAYERS {
            w.players[i].alive = life::DEAD;
        }
        for i in 0..MAX_PLAYERS {
            if w.joined[i] != 0 {
                // SAFETY: `Stats` contiene solo numeri.
                w.stats[i] = unsafe { std::mem::zeroed() };
                spawn_player(w, i, true);
            }
        }
    } else {
        w.m.phase = phase::PAUSE;
        w.m.timer = w.cfg.first_pause;
        for i in 0..MAX_PLAYERS {
            if w.joined[i] != 0 {
                // SAFETY: `Stats` contiene solo numeri.
                w.stats[i] = unsafe { std::mem::zeroed() };
                spawn_player(w, i, true);
            }
        }
    }
    remember(w);
    if mode::is_dm(cur_mode) {
        let cur = w.phist[w.m.tick as usize % HISTORY];
        w.phist = [cur; HISTORY];
        w.pview = cur;
    }
}

pub fn begin_wave(w: &mut World, n: u32) {
    let players = w.joined.iter().sum::<u32>();
    w.m.wave = n;
    w.m.phase = phase::WAVE;
    w.m.to_spawn = wave_count(&w.cfg, n, players);
    w.m.spawn_t = 1.5;
    w.m.last_t = 0.0;
    site::wave_begun(w);
    for i in 0..MAX_PLAYERS {
        w.players[i].fixed = 0;
        if w.joined[i] != 0 && w.players[i].alive == 0 {
            spawn_player(w, i, false);
        } else if n > 1 && w.joined[i] != 0 {
            w.players[i].grenades = (w.players[i].grenades + w.cfg.grenade_wave as u32).min(w.cfg.grenade_max as u32);
        }
    }
    w.event(ev::WAVE, n, w.m.to_spawn, 0.0, 0.0, 0.0);
}

pub fn tick(w: &mut World) {
    w.m.tick += 1;
    if w.m.phase == phase::IDLE {
        remember(w);
        return;
    }
    if mode::is_dm(w.m.mode) {
        heal(w);
        dm_respawn(w);
        site::tick(w);
        grenade::tick(w);
        run_dm_match(w);
        remember(w);
        return;
    }
    heal(w);
    ground(w);
    site::tick(w);
    grenade::tick(w);
    refresh_field(w);
    run_match(w);
    for e in 0..MAX_ENEMIES {
        if w.en.state[e] != st::FREE {
            think(w, e);
        }
    }
    separate(w);
    remember(w);
}

/// Salva la posizione di nemici e giocatori: serve a colpire ciò che il giocatore vedeva.
pub fn remember(w: &mut World) {
    let seen = |v: f32| ((v + 20.0) * 512.0 + 0.5).floor() / 512.0 - 20.0;
    let slot = w.m.tick as usize % HISTORY;
    if mode::is_dm(w.m.mode) {
        let ph = &mut w.phist[slot];
        for i in 0..MAX_PLAYERS {
            let p = &w.players[i];
            ph.x[i] = seen(p.x);
            ph.y[i] = seen(p.y);
            ph.z[i] = seen(p.z);
            ph.yaw[i] = p.yaw as f32 * (std::f32::consts::TAU / 65536.0);
            ph.alive[i] = p.alive;
            ph.generation[i] = w.pgen[i];
            ph.crouch[i] = if p.crouch > 0.35 || p.slide_t > 0.0 { 1.0 } else { 0.0 };
        }
        return;
    }
    let h = &mut w.hist[slot];
    // Stesso arrotondamento degli snapshot (proto.ts): il server urta e colpisce esattamente ciò che si vede.
    h.x = w.en.x.map(seen);
    h.z = w.en.z.map(seen);
    h.y = w.en.y.map(|v| (v * 30.0 + 0.5).floor() / 30.0);
    h.yaw = w.en.yaw;
    h.hp = w.en.hp;
    h.state = w.en.state;
    h.generation = w.en.generation;
    h.kind = w.en.kind;
    h.buff = w.en.buff.map(|v| (v > 0.0) as u32);
}

fn dm_respawn(w: &mut World) {
    if w.m.phase != phase::WAVE {
        return;
    }
    for i in 0..MAX_PLAYERS {
        if w.joined[i] == 0 || w.players[i].alive != life::DEAD {
            continue;
        }
        w.players[i].respawn = (w.players[i].respawn.min(w.cfg.dm_respawn) - DT).max(0.0);
        if w.players[i].respawn <= 0.0 {
            spawn_player(w, i, false);
        }
    }
}

/// Vincitore in Deathmatch: chi ha più punti; in caso di parità vince chi ha fatto l'ultima uccisione.
pub fn dm_winner(w: &World) -> Option<usize> {
    let mut best: Option<(u32, u32, usize)> = None;
    for i in 0..MAX_PLAYERS {
        if w.joined[i] == 0 {
            continue;
        }
        let sc = w.players[i].score;
        let lk = w.stats[i].last_kill;
        if best.is_none_or(|b| (sc, lk) > (b.0, b.1)) {
            best = Some((sc, lk, i));
        }
    }
    best.map(|b| b.2)
}

/// Squadra vincitrice in Deathmatch a squadre (0 = Rossa, 1 = Blu); in parità vince l'ultima uccisione.
pub fn tdm_winner(w: &World) -> Option<usize> {
    let (s0, s1) = (w.m.team_score[0], w.m.team_score[1]);
    if s0 == 0 && s1 == 0 {
        return None;
    }
    if (s0, w.m.team_last_kill[0]) >= (s1, w.m.team_last_kill[1]) { Some(0) } else { Some(1) }
}

fn run_dm_match(w: &mut World) {
    if w.m.phase != phase::WAVE {
        return;
    }
    if ladder_done(w) {
        w.m.timer = w.m.timer.min(LADDER_HOLD);
    }
    w.m.timer = (w.m.timer - DT).max(0.0);
    if w.m.timer <= 0.0 {
        w.m.phase = phase::OVER;
        let winner = if w.m.mode == mode::TEAM_DEATHMATCH {
            tdm_winner(w).map_or(255, |t| t as u32)
        } else {
            dm_winner(w).map_or(255, |i| i as u32)
        };
        w.event(ev::OVER, winner, 0, 0.0, 0.0, 0.0);
    }
}

/// Infligge danno PvP in Deathmatch: morte istantanea a 0 HP, +1 punto e kWh all'uccisore.
/// Nel Gioco delle armi niente kWh, e al posto dei punti si sale nella scala.
#[allow(clippy::too_many_arguments)]
pub(crate) fn hurt_player(w: &mut World, attacker: usize, victim: usize, dmg: f32, head: bool, source: u32, from_x: f32, from_z: f32) -> bool {
    if victim >= MAX_PLAYERS || w.players[victim].alive != life::UP || w.m.god != 0 {
        return false;
    }
    if attacker < MAX_PLAYERS && attacker != victim && is_ally(w, attacker, victim) {
        return false;
    }
    if ladder_done(w) {
        return false;
    }
    let ladder = w.m.mode == mode::GUN_GAME;
    let p = &mut w.players[victim];
    p.hp = (p.hp - dmg).max(0.0);
    p.heal = w.cfg.heal_wait;
    let (hp_left, killed, vx, vy, vz) = (p.hp as u32, p.hp <= 0.0, p.x, p.y, p.z);
    w.stats[victim].hurts += 1;
    w.event(ev::HURT, victim as u32, hp_left, from_x, vy + 1.3, from_z);

    if attacker < MAX_PLAYERS && attacker != victim {
        let c = w.cfg;
        let mut gain = if ladder { 0 } else { c.dm_k_hit as u32 };
        w.stats[attacker].k_hits += gain;
        if killed {
            let k = if ladder { 0 } else if head { c.dm_k_head as u32 } else { c.dm_k_kill as u32 };
            gain += k;
            w.players[attacker].score += !ladder as u32;
            w.stats[attacker].kills += 1;
            w.stats[attacker].last_kill = w.m.tick;
            if w.m.mode == mode::TEAM_DEATHMATCH {
                let tm = (w.players[attacker].team & 1) as usize;
                w.m.team_score[tm] += 1;
                w.m.team_last_kill[tm] = w.m.tick;
            }
            if head {
                w.stats[attacker].heads += 1;
                w.stats[attacker].k_heads += k;
            } else {
                w.stats[attacker].k_kills += k;
            }
        }
        w.players[attacker].kwh += gain;
        let cr = w.pview.crouch[victim].clamp(0.0, 1.0);
        w.event(
            ev::HIT,
            attacker as u32,
            head as u32 | (killed as u32) << 1 | gain << 8 | (victim as u32) << 24,
            vx,
            vy + if head { ray::HEAD_Y - 0.56 * cr } else { 1.1 - 0.35 * cr },
            vz,
        );
    }

    if killed {
        let p = &mut w.players[victim];
        p.alive = life::DEAD;
        p.life_at = w.m.tick + 1;
        p.respawn = w.cfg.dm_respawn;
        p.burst = 0;
        p.slow = 0.0;
        p.crouch = 0.0;
        p.slide_t = 0.0;
        p.slide_cd = 0.0;
        let dropped = if p.cook > 0.0 {
            let rem = p.cook;
            p.cook = 0.0;
            p.grenades = p.grenades.saturating_sub(1);
            Some((rem, p.x, p.y + 0.6, p.z))
        } else {
            None
        };
        w.stats[victim].downs += 1;
        let killer_byte = if attacker < MAX_PLAYERS && attacker != victim { attacker as u32 } else { 255 };
        w.event(
            ev::DEAD,
            victim as u32,
            killer_byte | ((source & 0xff) << 8) | ((head as u32) << 16),
            vx,
            vy + 1.0,
            vz,
        );
        if ladder {
            climb_ladder(w, attacker, victim, source);
        } else {
            site::drop_weapon(w, victim);
        }
        if let Some((rem, gx, gy, gz)) = dropped {
            grenade::spawn(w, victim, gx, gy, gz, 0.0, 1.0, 0.0, rem);
        }
    }
    true
}

fn heal(w: &mut World) {
    let base_hp = w.cfg.hp;
    let heal_rate = w.cfg.heal_rate;
    for p in w.players.iter_mut().filter(|p| p.alive == life::UP) {
        let max = base_hp * if site::has(p, site::badge::HEALTH) { 2.0 } else { 1.0 };
        p.hp = p.hp.min(max); // un amministratore può averla abbassata, o si è perso il badge
        if p.hp == max {
            continue;
        }
        p.heal -= DT;
        if p.heal <= 0.0 {
            p.hp = (p.hp + heal_rate * DT).min(max);
        }
    }
}

/// Chi è a terra: il tempo scorre, tranne mentre qualcuno lo rialza.
fn ground(w: &mut World) {
    for i in 0..MAX_PLAYERS {
        let p = &mut w.players[i];
        p.safe = (p.safe - DT).max(0.0);
        if p.alive != life::DOWN {
            continue;
        }
        if p.help_t > 0.0 {
            p.help_t -= DT;
            continue;
        }
        p.help = 0.0;
        p.down -= DT;
        if p.down > 0.0 {
            continue;
        }
        if p.auto != 0 {
            rise(w, i, 255);
        } else {
            p.alive = life::DEAD;
            let (x, y, z) = (p.x, p.y, p.z);
            w.event(ev::DEAD, i as u32, 0, x, y + 1.0, z);
        }
    }
}

fn fall(w: &mut World, i: usize) {
    let alone = w.joined.iter().sum::<u32>() == 1;
    let c = w.cfg;
    let p = &mut w.players[i];
    p.alive = life::DOWN;
    p.life_at = w.m.tick + 1;
    p.auto = (alone && p.lives > 0) as u32;
    p.lives -= p.auto;
    p.down = if p.auto != 0 { c.solo_secs } else { c.down_secs };
    (p.fix, p.helping, p.help, p.help_t) = (0.0, 0, 0.0, 0.0); // lo slancio finisce in `player::step`
    (p.crouch, p.slide_t, p.slide_cd) = (0.0, 0.0, 0.0);
    p.burst = 0;
    if let Some(last) = p.badges.iter().rposition(|b| *b != 0) {
        p.badges[last] = 0;
    }
    let dropped = if p.cook > 0.0 {
        let rem = p.cook;
        p.cook = 0.0;
        p.grenades = p.grenades.saturating_sub(1);
        Some((rem, p.x, p.y + 0.6, p.z))
    } else {
        None
    };
    let (x, y, z, auto) = (p.x, p.y, p.z, p.auto);
    w.stats[i].downs += 1;
    w.event(ev::DOWN, i as u32, auto, x, y + 1.0, z);
    if let Some((rem, gx, gy, gz)) = dropped {
        grenade::spawn(w, i, gx, gy, gz, 0.0, 1.0, 0.0, rem);
    }
}

/// `by`: chi lo ha rialzato, 255 se si è rialzato da solo.
pub fn rise(w: &mut World, i: usize, by: u32) {
    let c = w.cfg;
    let p = &mut w.players[i];
    p.alive = life::UP;
    p.life_at = w.m.tick + 1;
    let mult = if site::has(p, site::badge::HEALTH) { 2.0 } else { 1.0 };
    p.hp = (c.aid_hp * mult).min(c.hp * mult);
    p.heal = c.heal_wait;
    p.safe = c.safe_secs;
    (p.down, p.help, p.help_t, p.auto) = (0.0, 0.0, 0.0, 0);
    (p.heat, p.overheated) = (0.0, 0.0);
    let (x, y, z) = (p.x, p.y, p.z);
    w.event(ev::UP, i as u32, by, x, y + 1.0, z);
    // La scossa della batteria tampone fa largo intorno, da soli più che in compagnia.
    let (reach, push, stop) = if by == 255 { (4.5, 9.0, 1.6) } else { (2.2, 5.0, 0.7) };
    for e in 0..MAX_ENEMIES {
        let (dx, dz) = (w.en.x[e] - x, w.en.z[e] - z);
        let d = dx.hypot(dz).max(0.05);
        if w.en.state[e] >= st::CHASE && (w.en.y[e] - y).abs() < site::SAME && d < reach {
            w.en.vx[e] += dx / d * push;
            w.en.vz[e] += dz / d * push;
            w.en.stagger[e] = w.en.stagger[e].max(stop);
        }
    }
}

/// Al massimo un campo per tick: il costo resta piatto anche con sei giocatori.
fn refresh_field(w: &mut World) {
    for _ in 0..MAX_PLAYERS {
        let i = w.m.field_next as usize % MAX_PLAYERS;
        w.m.field_next += 1;
        let p = w.players[i];
        if p.alive == life::UP && w.nav.goal[i] != nav::cell(p.x, p.z, p.floor) as u32 {
            w.nav.flood(i, p.x, p.z, p.floor);
            return;
        }
    }
}

fn run_match(w: &mut World) {
    let cap = alive_cap(w.joined.iter().sum::<u32>());
    let m = &mut w.m;
    m.alive = w.en.state.iter().filter(|s| **s != st::FREE).count() as u32;
    match m.phase {
        phase::PAUSE => {
            m.timer -= DT;
            if m.timer <= 0.0 {
                let next = m.wave + 1;
                begin_wave(w, next);
            }
        }
        phase::WAVE => {
            // Finisce quando nessuno è in piedi, a meno che chi è solo non stia per rialzarsi.
            if w.joined.iter().zip(&w.players).all(|(j, p)| *j == 0 || (p.alive != life::UP && p.auto == 0)) {
                m.phase = phase::OVER;
                m.timer = 0.0;
                let wave = m.wave;
                w.event(ev::OVER, wave, 0, 0.0, 0.0, 0.0);
                return;
            }
            if m.to_spawn > 0 {
                m.spawn_t -= DT;
                if m.spawn_t <= 0.0 && (m.alive as usize) < cap {
                    spawn_enemy(w);
                }
                return;
            }
            // L'ultimo può restare in vita per prendere fiato, ma non all'infinito.
            m.last_t = if m.alive <= 1 { m.last_t + DT } else { 0.0 };
            if m.alive == 0 || m.last_t > w.cfg.last_wait {
                m.phase = phase::PAUSE;
                m.timer = if m.alive == 0 { w.cfg.pause } else { 0.0 };
                let wave = m.wave;
                w.event(ev::CLEAR, wave, 0, 0.0, 0.0, 0.0);
                site::wave_cleared(w);
            }
        }
        _ => {}
    }
}

fn spawn_enemy(w: &mut World) {
    let Some(e) = w.en.state.iter().position(|s| *s == st::FREE) else { return };
    let wave = w.m.wave as f32;
    let players_n = w.joined.iter().sum::<u32>().max(1);
    let players = players_n as f32;
    let slot_seq = w.m.to_spawn;
    w.m.to_spawn -= 1;
    w.m.spawn_t = (w.cfg.gap * w.cfg.gap_decay.powf(wave - 1.0)).max(w.cfg.gap_min) / players.sqrt() * (0.7 + 0.6 * w.rand());

    // Scelta deterministica della categoria in base all'ondata e al numero di giocatori.
    let zamp_base = if w.m.wave >= 18 { 4 } else if w.m.wave >= 15 { 3 } else if w.m.wave >= 11 { 2 } else { 1 };
    let zamp_cap = zamp_base + ((players_n - 1) / 2) as usize;
    let zamp_mod = if w.m.wave >= 16 { 7 } else { 9 };
    let zamp_live = (0..MAX_ENEMIES).filter(|k| w.en.state[*k] != st::FREE && w.en.kind[*k] == kind::ZAMPOGNARO).count();
    let folata_share = (((wave - w.cfg.folata_wave + 1.0) * 0.08).min(0.28) + (wave - 10.0).max(0.0) * 0.015).clamp(0.0, 0.40);
    let e_kind = if wave >= w.cfg.zampognaro_wave && slot_seq % zamp_mod == 4 && zamp_live < zamp_cap {
        kind::ZAMPOGNARO
    } else if wave >= w.cfg.folata_wave && (slot_seq as f32 * 0.381_966).fract() < folata_share {
        kind::FOLATA
    } else {
        kind::BRINATO
    };

    // Posto nella sequenza dell'ondata, sparpagliato: non arrivano tutti i veloci insieme. A parità di ondata la composizione è la stessa.
    let mix = (slot_seq as f32 * 0.618_034).fract();
    let base_speed = if mix < fast_share(&w.cfg, wave) { w.cfg.run } else { w.cfg.slow };
    let high_speed = 1.0 + ((wave - 10.0).max(0.0) * 0.015).min(0.18);
    let (hp_mult, speed) = match e_kind {
        kind::FOLATA => (0.55, w.cfg.run * 1.18 * high_speed),
        kind::ZAMPOGNARO => (2.6, w.cfg.zampognaro_speed * high_speed),
        _ => (1.0, base_speed * high_speed),
    };
    let hp = wave_hp(&w.cfg, w.m.wave) * hp_mult;
    let skill_t = 1.5 + 1.5 * w.rand();
    let vary = 0.92 + 0.16 * w.rand();
    let en = &mut w.en;
    en.kind[e] = e_kind;
    en.hp[e] = hp;
    en.max[e] = hp;
    en.generation[e] = (en.generation[e] + 1) & 15;
    en.stagger[e] = 0.0;
    en.slow[e] = 0.0;
    en.buff[e] = 0.0;
    en.skill_t[e] = skill_t;
    en.strafe[e] = if e.is_multiple_of(2) { 1.0 } else { -1.0 };
    en.lunge_hit[e] = 0;
    en.target[e] = u32::MAX;
    en.speed[e] = speed * vary;
    place_outside(w, e);
}

/// Metri a piedi tra un ingresso e il giocatore più vicino, e distanza in linea d'aria.
fn nearest(w: &World, g: &Opening) -> (f32, f32) {
    let (x, z, floor) = (g.x + g.nx * 0.9, g.z + g.nz * 0.9, g.sky);
    let mut best = (f32::MAX, f32::MAX);
    for i in 0..MAX_PLAYERS {
        let p = &w.players[i];
        if p.alive != life::UP {
            continue;
        }
        let cost = w.nav.cost(i, x, z, floor);
        if cost != nav::FAR {
            best.0 = best.0.min(cost as f32 / 12.5);
        }
        if p.floor == floor {
            best.1 = best.1.min((p.x - g.x).hypot(p.z - g.z));
        }
    }
    best
}

fn place_outside(w: &mut World, e: usize) {
    // Contano gli ingressi raggiungibili entro un certo cammino: così la pressione segue i giocatori.
    let n = w.map.n_open as usize;
    let mut weight = [0.0f32; MAX_OPENINGS];
    let mut closest = (f32::MAX, None);
    for o in 0..n {
        let g = w.map.open[o];
        if g.active == 0 {
            continue;
        }
        let (walk, sight) = nearest(w, &g);
        if g.sky != 0 && sight < UNSEEN {
            continue; // dall'alto cadrebbe addosso a qualcuno
        }
        if walk < closest.0 || closest.1.is_none() {
            closest = (walk, Some(o));
        }
        if walk < w.cfg.far {
            let queue = (0..MAX_ENEMIES).filter(|k| matches!(w.en.state[*k], st::OUTSIDE | st::TEAR) && w.en.open[*k] == o as u32).count();
            let boost = if g.portone != 0 { 1.45 } else { 1.0 };
            weight[o] = site::pull(w, &g) * boost / ((1.0 + 0.6 * queue as f32) * (8.0 + walk));
        }
    }
    let total: f32 = weight.iter().sum();
    let mut left = w.rand() * total;
    let mut pick = closest.1;
    if total > 0.0 {
        for (o, v) in weight.iter().enumerate().filter(|(_, v)| **v > 0.0) {
            pick = Some(o);
            left -= v;
            if left < 0.0 {
                break;
            }
        }
    }
    let Some(o) = pick else { return };
    let g = w.map.open[o];
    let back = 9.0 + 3.0 * w.rand();
    let side = (w.rand() - 0.5) * 8.0;
    let en = &mut w.en;
    en.open[e] = o as u32;
    en.vx[e] = 0.0;
    en.vz[e] = 0.0;
    en.vy[e] = 0.0;
    en.check_t[e] = 0.0;
    en.back[e] = st::CHASE;
    if g.sky != 0 {
        (en.x[e], en.z[e], en.y[e], en.floor[e]) = (g.x + side * 0.06, g.z - side * 0.06, 2.0 * FLOOR, 1);
        en.state[e] = st::DROP;
        en.timer[e] = CREAK;
        w.event(ev::SKY, o as u32, 0, g.x, 2.0 * FLOOR, g.z);
        return;
    }
    en.state[e] = st::OUTSIDE;
    en.x[e] = g.x - g.nx * back + g.nz * side;
    en.z[e] = g.z - g.nz * back + g.nx * side;
    (en.y[e], en.floor[e]) = (0.0, 0);
    en.yaw[e] = (-g.nx).atan2(-g.nz);
    en.timer[e] = 0.0;
}

/// Quanto avanza in un tick il tempo di uno stato: i gesti seguono il ritmo, assi e lucernario no.
fn clock(c: &Cfg, state: u32) -> f32 {
    if matches!(state, st::CLIMB | st::WINDUP | st::RECOVER | st::LUNGE | st::CHANT) { DT * c.tempo } else { DT }
}

fn think(w: &mut World, e: usize) {
    let c = w.cfg;
    w.en.timer[e] -= clock(&c, w.en.state[e]);
    w.en.slow[e] = (w.en.slow[e] - DT).max(0.0);
    w.en.buff[e] = (w.en.buff[e] - DT).max(0.0);
    w.en.skill_t[e] = (w.en.skill_t[e] - DT).max(0.0);
    let y = w.en.y[e];
    let g = w.map.open[w.en.open[e] as usize];
    let o = w.en.open[e] as usize;
    let (x, z) = (w.en.x[e], w.en.z[e]);
    let ek = w.en.kind[e];
    if w.en.stagger[e] > 0.0 {
        let stag = w.en.stagger[e];
        w.en.stagger[e] -= DT;
        // Un colpo pesante interrompe l'attacco (o il canto dello Zampognaro se forte).
        if matches!(w.en.state[e], st::WINDUP | st::LUNGE) || (w.en.state[e] == st::CHANT && stag > 0.25) {
            w.en.state[e] = if w.en.back[e] == st::LUNGE { st::CHASE } else { w.en.back[e] };
        }
        // Chi scavalca o cade finisce comunque il movimento.
        if !matches!(w.en.state[e], st::CLIMB | st::DROP) {
            drive(w, e, 0.0, 0.0, 5.0);
            return;
        }
    }
    match w.en.state[e] {
        st::OUTSIDE => {
            let depth = (g.x - x) * g.nx + (g.z - z) * g.nz; // metri ancora fuori
            let speed = w.en.speed[e].max(2.4); // fuori non si perde tempo
            // Prima arrivano al vetro, poi lo costeggiano fino all'ingresso: da dentro si vedono sfilare.
            let along = (x - g.x) * g.nz.abs() + (z - g.z) * g.nx.abs();
            // Sul portone principale i nemici si distribuiscono lungo la larghezza di 3,5 m per non sovrapporsi.
            let spread = if g.portone != 0 { ((e % 3) as f32 - 1.0) * 0.85 } else { 0.0 };
            let (goal, off) = if depth > 1.7 && along.abs() > g.half { (1.3, along) } else { (0.55 + (along - spread).abs().min(2.0) * 0.35, spread) };
            let (tx, tz) = (g.x - g.nx * goal + g.nz.abs() * off - x, g.z - g.nz * goal + g.nx.abs() * off - z);
            let l = tx.hypot(tz).max(0.01);
            face(w, e, tx, tz);
            drive(w, e, tx / l * speed, tz / l * speed, 6.0);
            let side = ((x - g.x) * g.nz + (z - g.z) * g.nx).abs();
            if depth < 0.95 && side < g.half + 0.2 {
                let busy = (0..MAX_ENEMIES).filter(|k| matches!(w.en.state[*k], st::TEAR | st::CLIMB) && w.en.open[*k] == o as u32).count();
                let max_tear = if g.portone != 0 { 3 } else { TEARERS };
                if w.panels[o] == 0 && !climbing(w, o) {
                    start_climb(w, e);
                } else if w.panels[o] > 0 && busy < max_tear {
                    w.en.state[e] = st::TEAR;
                    w.en.timer[e] = tear_time(&c, ek, w.en.buff[e] > 0.0);
                }
            }
        }
        st::TEAR => {
            face(w, e, g.nx, g.nz);
            drive(w, e, 0.0, 0.0, 8.0);
            if w.panels[o] == 0 {
                if climbing(w, o) {
                    w.en.state[e] = st::OUTSIDE;
                } else {
                    start_climb(w, e);
                }
                return;
            }
            // Con le assi già rotte, chi sta troppo vicino all'ingresso si prende un'artigliata.
            if w.panels[o] <= 3 && near_player(w, x, y, z, c.reach).is_some() {
                windup(w, e, st::TEAR);
                return;
            }
            if w.en.timer[e] <= 0.0 {
                w.panels[o] -= 1;
                w.en.timer[e] = tear_time(&c, ek, w.en.buff[e] > 0.0);
                let left = w.panels[o];
                w.event(ev::TORN, o as u32, left, g.x, 1.4, g.z);
            }
        }
        st::CLIMB => {
            let climb_secs = climb_time(&c, ek);
            let f = 1.0 - (w.en.timer[e] / climb_secs).clamp(0.0, 1.0);
            let d = -0.6 + 1.5 * f;
            let side = if g.nx.abs() > 0.5 {
                (w.en.check_z[e] - g.z).clamp(0.3 - g.half, g.half - 0.3)
            } else {
                (w.en.check_x[e] - g.x).clamp(0.3 - g.half, g.half - 0.3)
            };
            w.en.x[e] = g.x + g.nx * d + g.nz.abs() * side;
            w.en.z[e] = g.z + g.nz * d + g.nx.abs() * side;
            if w.en.timer[e] <= 0.0 {
                w.en.state[e] = st::CHASE;
                w.en.check_t[e] = 0.0;
            }
        }
        st::DROP => {
            if w.en.timer[e] <= 0.0 {
                w.en.vy[e] -= 18.0 * DT;
                w.en.y[e] += w.en.vy[e] * DT;
                if w.en.y[e] <= FLOOR {
                    (w.en.y[e], w.en.vy[e]) = (FLOOR, 0.0);
                    w.en.state[e] = st::CHASE;
                }
            }
        }
        st::CHASE => chase(w, e),
        st::WINDUP => {
            let i = w.en.target[e] as usize;
            if i < MAX_PLAYERS {
                let (dx, dz) = (w.players[i].x - x, w.players[i].z - z);
                face(w, e, dx, dz);
                if w.en.timer[e] <= 0.0 {
                    if w.en.back[e] == st::LUNGE {
                        let d = dx.hypot(dz).max(0.01);
                        w.en.vx[e] = dx / d * 9.4 * c.tempo;
                        w.en.vz[e] = dz / d * 9.4 * c.tempo;
                        w.en.yaw[e] = (-dx).atan2(-dz);
                        w.en.state[e] = st::LUNGE;
                        w.en.timer[e] = 0.32;
                        w.en.skill_t[e] = 3.5;
                        w.en.lunge_hit[e] = 0;
                        w.en.back[e] = st::CHASE;
                        return;
                    }
                    match ek {
                        kind::ZAMPOGNARO => {
                            let reach = c.reach * 1.25;
                            for p_idx in 0..MAX_PLAYERS {
                                let p = w.players[p_idx];
                                if p.alive == life::UP && (p.y - y).abs() < site::SAME && (p.x - x).hypot(p.z - z) < reach {
                                    strike_dmg(w, p_idx, x, z, c.hit * 1.375);
                                }
                            }
                            w.en.state[e] = st::RECOVER;
                            w.en.timer[e] = 0.95;
                        }
                        kind::FOLATA => {
                            if dx.hypot(dz) < c.reach * 0.9 && (w.players[i].y - y).abs() < site::SAME && w.players[i].alive == life::UP {
                                strike_dmg(w, i, x, z, c.hit * 0.7);
                            }
                            w.en.state[e] = st::RECOVER;
                            w.en.timer[e] = 0.55;
                        }
                        _ => {
                            if dx.hypot(dz) < c.reach && (w.players[i].y - y).abs() < site::SAME && w.players[i].alive == life::UP {
                                strike_dmg(w, i, x, z, c.hit);
                            }
                            w.en.state[e] = st::RECOVER;
                            w.en.timer[e] = c.recover;
                        }
                    }
                }
            } else {
                w.en.state[e] = if w.en.back[e] == st::LUNGE { st::CHASE } else { w.en.back[e] };
            }
            drive(w, e, 0.0, 0.0, 7.0);
        }
        st::LUNGE => {
            let (sy, cy) = w.en.yaw[e].sin_cos();
            let spd = if w.en.timer[e] > 0.1 { 9.4 } else { 7.2 } * c.tempo; // più piano ma più a lungo: la distanza non cambia
            drive(w, e, -sy * spd, -cy * spd, 12.0);
            if w.en.lunge_hit[e] == 0 {
                if let Some(p_idx) = near_player(w, w.en.x[e], y, w.en.z[e], 1.25) {
                    strike_dmg(w, p_idx, w.en.x[e], w.en.z[e], c.hit * 0.7);
                    w.en.lunge_hit[e] = 1;
                    w.en.state[e] = st::RECOVER;
                    w.en.timer[e] = 0.65;
                    return;
                }
            }
            if w.en.timer[e] <= 0.0 {
                w.en.state[e] = st::RECOVER;
                w.en.timer[e] = 0.65;
            }
        }
        st::CHANT => {
            let prev = w.en.timer[e] + clock(&c, st::CHANT);
            drive(w, e, 0.0, 0.0, 8.0);
            let i = w.en.target[e] as usize;
            if i < MAX_PLAYERS {
                face(w, e, w.players[i].x - x, w.players[i].z - z);
            }
            if (prev > 0.9 && w.en.timer[e] <= 0.9) || w.en.timer[e] <= 0.0 {
                buff_allies(w, e);
            }
            if w.en.timer[e] <= 0.0 {
                w.en.state[e] = st::CHASE;
                w.en.check_t[e] = 0.0;
            }
        }
        _ => {
            drive(w, e, 0.0, 0.0, 7.0);
            if w.en.timer[e] <= 0.0 {
                w.en.state[e] = w.en.back[e];
                w.en.timer[e] = tear_time(&c, ek, w.en.buff[e] > 0.0);
            }
        }
    }
}

fn tear_time(c: &Cfg, ek: u32, buffed: bool) -> f32 {
    let kind_mult = match ek {
        kind::ZAMPOGNARO => 0.65,
        kind::FOLATA => 1.15,
        _ => 1.0,
    };
    let buff_mult = if buffed { 0.75 } else { 1.0 };
    c.tear_secs * kind_mult * buff_mult
}

fn climb_time(c: &Cfg, ek: u32) -> f32 {
    c.climb_secs * match ek {
        kind::FOLATA => 0.65,
        kind::ZAMPOGNARO => 1.2,
        _ => 1.0,
    }
}

fn buff_allies(w: &mut World, e: usize) {
    let (x, y, z) = (w.en.x[e], w.en.y[e], w.en.z[e]);
    for k in 0..MAX_ENEMIES {
        if k != e && w.en.state[k] != st::FREE && (w.en.y[k] - y).abs() < 2.2 && (w.en.x[k] - x).hypot(w.en.z[k] - z) <= 9.0 {
            w.en.buff[k] = w.en.buff[k].max(5.0);
        }
    }
}

fn climbing(w: &World, o: usize) -> bool {
    (0..MAX_ENEMIES).any(|k| w.en.state[k] == st::CLIMB && w.en.open[k] == o as u32 && w.en.timer[k] > climb_time(&w.cfg, w.en.kind[k]) * 0.45)
}

fn start_climb(w: &mut World, e: usize) {
    w.en.state[e] = st::CLIMB;
    w.en.timer[e] = climb_time(&w.cfg, w.en.kind[e]);
    w.en.check_x[e] = w.en.x[e];
    w.en.check_z[e] = w.en.z[e];
    w.en.vx[e] = 0.0;
    w.en.vz[e] = 0.0;
}

fn near_player(w: &World, x: f32, y: f32, z: f32, r: f32) -> Option<usize> {
    (0..MAX_PLAYERS).find(|i| w.players[*i].alive == life::UP && (w.players[*i].y - y).abs() < site::SAME && (w.players[*i].x - x).hypot(w.players[*i].z - z) < r)
}

fn windup(w: &mut World, e: usize, back: u32) {
    let ek = w.en.kind[e];
    let reach = if ek == kind::ZAMPOGNARO { w.cfg.reach * 1.2 } else { w.cfg.reach };
    if let Some(i) = near_player(w, w.en.x[e], w.en.y[e], w.en.z[e], reach) {
        w.en.target[e] = i as u32;
    }
    w.en.back[e] = back;
    w.en.check_t[e] = 0.0;
    w.en.state[e] = st::WINDUP;
    w.en.timer[e] = if ek == kind::ZAMPOGNARO { 0.55 } else { w.cfg.windup };
    let (x, y, z) = (w.en.x[e], w.en.y[e], w.en.z[e]);
    w.event(ev::WINDUP, e as u32, ek, x, y + 1.5, z);
}

pub(crate) fn strike_dmg(w: &mut World, i: usize, x: f32, z: f32, dmg: f32) {
    let c = w.cfg;
    if w.m.god != 0 || w.players[i].safe > 0.0 {
        return;
    }
    let p = &mut w.players[i];
    p.hp = (p.hp - dmg).max(0.0);
    p.heal = c.heal_wait;
    let (hp, dead, y) = (p.hp as u32, p.hp <= 0.0, p.y);
    w.stats[i].hurts += 1;
    w.event(ev::HURT, i as u32, hp, x, y + 1.3, z);
    if dead {
        fall(w, i);
    }
}

fn chase(w: &mut World, e: usize) {
    let (x, y, z, floor) = (w.en.x[e], w.en.y[e], w.en.z[e], w.en.floor[e]);
    let ek = w.en.kind[e];
    // Le decisioni costose dieci volte al secondo, sfasate tra i nemici.
    if (w.m.tick as usize + e).is_multiple_of(6) {
        let cur = w.en.target[e] as usize;
        let score = |i: usize| if w.players[i].alive == life::UP { w.nav.cost(i, x, z, floor) as f32 } else { f32::MAX };
        let mut best = if cur < MAX_PLAYERS { (score(cur) * 0.8, cur) } else { (f32::MAX, MAX_PLAYERS) };
        for i in 0..MAX_PLAYERS {
            let s = score(i);
            if s < best.0 {
                best = (s, i);
            }
        }
        w.en.target[e] = if best.0 < f32::MAX { best.1 as u32 } else { u32::MAX };
        w.en.direct[e] = 0;
        if best.1 < MAX_PLAYERS {
            let p = &w.players[best.1];
            w.en.direct[e] = (p.floor == floor && (p.y - y).abs() < 1.0 && (p.x - x).hypot(p.z - z) < 7.0 && ray::clear(&w.map, x, z, p.x, p.z, y, BODY)) as u32;
        }
    }
    let i = w.en.target[e] as usize;
    if i >= MAX_PLAYERS || w.players[i].alive != life::UP {
        w.en.target[e] = u32::MAX;
        w.en.check_t[e] = 0.0; // aspetta che qualcuno si rialzi: non è incastrato
        drive(w, e, 0.0, 0.0, 6.0);
        return;
    }
    let (px, pz) = (w.players[i].x, w.players[i].z);
    let (dx, dz) = (px - x, pz - z);
    let d = dx.hypot(dz).max(0.01);

    // Zampognaro: suona la zampogna per potenziare i vicini.
    if ek == kind::ZAMPOGNARO && w.en.skill_t[e] <= 0.0 {
        let allies_near = (0..MAX_ENEMIES).any(|k| k != e && w.en.state[k] >= st::CHASE && (w.en.y[k] - y).abs() < 2.2 && (w.en.x[k] - x).hypot(w.en.z[k] - z) < 10.0);
        if allies_near || d < 16.0 {
            w.en.state[e] = st::CHANT;
            w.en.timer[e] = 1.8;
            w.en.skill_t[e] = 7.5;
            w.en.back[e] = st::CHASE;
            w.en.check_t[e] = 0.0;
            w.event(ev::CHANT, e as u32, 0, x, y + 1.8, z);
            buff_allies(w, e);
            return;
        }
    }

    // Folata: balzo/affondo a media distanza ravvicinata.
    if ek == kind::FOLATA && w.en.direct[e] != 0 && w.en.skill_t[e] <= 0.0 && d > 1.8 && d < 3.8 {
        w.en.back[e] = st::LUNGE;
        w.en.state[e] = st::WINDUP;
        w.en.timer[e] = 0.36;
        w.en.check_t[e] = 0.0;
        w.event(ev::WINDUP, e as u32, ek | 16, x, y + 1.5, z);
        return;
    }

    let attack_reach = w.cfg.reach * if ek == kind::ZAMPOGNARO { 0.92 } else { 0.78 };
    if d < attack_reach && w.en.direct[e] != 0 {
        windup(w, e, st::CHASE);
        return;
    }

    let (mut ux, mut uz) = if w.en.direct[e] != 0 { (dx / d, dz / d) } else { w.nav.dir(i, x, z, floor) };
    // Folata serpeggia lateralmente quando vede il bersaglio tra 2.4 e 8.5 m.
    if ek == kind::FOLATA && w.en.direct[e] != 0 && d > 2.4 && d < 8.5 {
        if (w.m.tick as usize + e * 13).is_multiple_of(84) {
            w.en.strafe[e] = -w.en.strafe[e];
        }
        let sx = -uz * w.en.strafe[e] * 0.48;
        let sz = ux * w.en.strafe[e] * 0.48;
        let nx = ux + sx;
        let nz = uz + sz;
        let l = nx.hypot(nz).max(0.01);
        ux = nx / l;
        uz = nz / l;
    }
    let boost = if w.en.buff[e] > 0.0 { 1.28 } else { 1.0 };
    let slow_mult = if w.en.slow[e] > 0.0 { w.cfg.slowed } else { 1.0 };
    let s = (w.en.speed[e] * boost).min(w.cfg.run * 1.315) * slow_mult; // potenziato, nessuno supera di oltre un terzo chi corre
    face(w, e, ux, uz);
    drive(w, e, ux * s, uz * s, 9.0);

    // La tapparella può averlo tagliato fuori: aspetta che si rialzi, non è incastrato.
    if w.site.trap_t[site::trap::SHUTTER] > 0.0 && w.nav.cost(i, x, z, floor) == nav::FAR {
        w.en.check_t[e] = 0.0;
    }
    // Fermo da tre secondi e lontano da tutti: rientra da un altro ingresso.
    w.en.check_t[e] += DT;
    if w.en.check_t[e] > 3.0 {
        let moved = (w.en.check_x[e] - x).hypot(w.en.check_z[e] - z);
        if moved < 0.4 && d > 4.0 {
            w.m.rescued += 1;
            w.en.generation[e] = (w.en.generation[e] + 1) & 15;
            place_outside(w, e);
            return;
        }
        w.en.check_t[e] = 0.0;
    }
    if w.en.check_t[e] == 0.0 || w.en.check_t[e] <= DT {
        w.en.check_x[e] = x;
        w.en.check_z[e] = z;
    }
}

fn face(w: &mut World, e: usize, dx: f32, dz: f32) {
    if dx.abs() + dz.abs() < 1e-4 {
        return;
    }
    let want = (-dx).atan2(-dz);
    let mut turn = want - w.en.yaw[e];
    let half = std::f32::consts::PI;
    turn -= ((turn + half) / (2.0 * half)).floor() * 2.0 * half;
    let y = w.en.yaw[e] + turn * (10.0 * DT);
    w.en.yaw[e] = y - ((y + half) / (2.0 * half)).floor() * 2.0 * half;
}

/// Accelera verso una velocità e sposta, senza attraversare i muri.
fn drive(w: &mut World, e: usize, vx: f32, vz: f32, grip: f32) {
    let k = (grip * DT).min(1.0);
    let en = &mut w.en;
    en.vx[e] += (vx - en.vx[e]) * k;
    en.vz[e] += (vz - en.vz[e]) * k;
    en.x[e] += en.vx[e] * DT;
    en.z[e] += en.vz[e] * DT;
}

fn separate(w: &mut World) {
    let en = &mut w.en;
    let solid = |s: u32| !matches!(s, st::FREE | st::CLIMB | st::DROP);
    for a in 0..MAX_ENEMIES {
        if !solid(en.state[a]) {
            continue;
        }
        for b in a + 1..MAX_ENEMIES {
            // Chi è dentro e chi è fuori non si spingono attraverso il muro.
            if !solid(en.state[b]) || (en.state[a] < st::CHASE) != (en.state[b] < st::CHASE) || (en.y[a] - en.y[b]).abs() > site::SAME {
                continue;
            }
            let (mut dx, dz) = (en.x[a] - en.x[b], en.z[a] - en.z[b]);
            let mut d2 = dx * dx + dz * dz;
            if d2 > APART * APART {
                continue;
            }
            if d2 < 1e-6 {
                dx = 0.01;
                d2 = 1e-4;
            }
            let d = d2.sqrt();
            let push = (APART - d) * 0.25 / d;
            en.x[a] += dx * push;
            en.z[a] += dz * push;
            en.x[b] -= dx * push;
            en.z[b] -= dz * push;
        }
    }
    for e in 0..MAX_ENEMIES {
        match w.en.state[e] {
            st::OUTSIDE | st::TEAR => {
                // Restano dal loro lato dell'ingresso finché non scavalcano.
                let g = w.map.open[w.en.open[e] as usize];
                let depth = (g.x - w.en.x[e]) * g.nx + (g.z - w.en.z[e]) * g.nz;
                if depth < 0.5 {
                    w.en.x[e] -= g.nx * (0.5 - depth);
                    w.en.z[e] -= g.nz * (0.5 - depth);
                }
            }
            st::CHASE | st::WINDUP | st::RECOVER | st::LUNGE | st::CHANT if w.en.back[e] != st::TEAR || matches!(w.en.state[e], st::CHASE | st::LUNGE | st::CHANT) => {
                let (mut x, mut z) = (w.en.x[e], w.en.z[e]);
                let y = w.en.y[e];
                for p in w.players.iter().filter(|p| p.alive == life::UP && (p.y - y).abs() < site::SAME) {
                    let (dx, dz) = (x - p.x, z - p.z);
                    let d = dx.hypot(dz);
                    if d < 0.75 && d > 1e-3 {
                        x += dx / d * (0.75 - d) * 0.5;
                        z += dz / d * (0.75 - d) * 0.5;
                    }
                }
                // Per chi è già dentro le finestre sono chiuse: una spinta non deve ricacciarlo nel vano, dove non c'è strada.
                player::collide(&w.map, &mut x, &mut z, y, y, BODY, true);
                w.en.x[e] = x;
                w.en.z[e] = z;
                site::settle(&w.map, x, z, &mut w.en.floor[e], &mut w.en.y[e], &mut w.en.vy[e]);
            }
            _ => {}
        }
    }
}
