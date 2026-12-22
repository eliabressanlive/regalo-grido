//! Brinati, ondate e andamento della partita. Solo il server chiama `tick`.

use crate::*;

const BODY: f32 = 0.27;
const APART: f32 = 0.62;
/// Al massimo due per volta sugli stessi pannelli: gli altri premono dietro.
const TEARERS: usize = 2;

pub fn wave_count(c: &Cfg, wave: u32, players: u32) -> u32 {
    ((c.base + c.per_wave * wave as f32) * (1.0 + c.per_player * (players.max(1) - 1) as f32)).round() as u32
}

pub fn wave_hp(c: &Cfg, wave: u32) -> f32 {
    let linear = (wave as f32).min(c.hp_linear);
    (c.hp0 + c.hp_step * (linear - 1.0)) * c.hp_growth.powf(wave as f32 - linear)
}

fn spawn_player(w: &mut World, i: usize, fresh: bool) {
    let keep = w.players[i];
    let start = w.weapons[1];
    // SAFETY: `Player` contiene solo numeri: tutti zeri è un valore valido.
    let mut p: Player = unsafe { std::mem::zeroed() };
    [p.x, p.z] = w.map.spawn[i];
    p.stamina = 1.0;
    p.hp = w.cfg.hp;
    p.alive = life::UP;
    p.lives = if fresh { w.cfg.solo_lives as u32 } else { keep.lives };
    p.weapon = [1, 0];
    p.mag = [start.mag as u32, 0];
    p.reserve = [start.reserve as u32, 0];
    p.kwh = if fresh { w.cfg.start_kwh as u32 } else { keep.kwh };
    p.shots = keep.shots;
    p.prev = keep.prev;
    w.players[i] = p;
}

pub fn join(w: &mut World, i: usize) {
    w.joined[i] = 1;
    // SAFETY: come sopra.
    w.stats[i] = unsafe { std::mem::zeroed() };
    spawn_player(w, i, true);
    // Durante la prima ondata si entra subito: i colleghi non aprono il link tutti insieme. Poi si aspetta la prossima.
    if w.m.phase == phase::OVER || (w.m.phase == phase::WAVE && w.m.wave > 1) {
        w.players[i].alive = 0;
    }
}

pub fn leave(w: &mut World, i: usize) {
    w.joined[i] = 0;
    w.players[i].alive = 0;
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
    p.safe = w.cfg.safe_secs.max(3.0); // il tempo di capire dove si è
    (p.help, p.help_t, p.helping, p.fix) = (0.0, 0.0, 0, 0.0);
    if p.alive == life::DEAD && w.m.phase == phase::PAUSE {
        spawn_player(w, i, false);
    }
}

pub fn start_match(w: &mut World, seed: u32) {
    let (tick, authority, god) = (w.m.tick, w.m.authority, w.m.god);
    // SAFETY: `Match` contiene solo numeri.
    w.m = unsafe { std::mem::zeroed() };
    w.m.tick = tick;
    w.m.authority = authority;
    w.m.god = god;
    w.m.rng = seed | 1;
    w.m.phase = phase::PAUSE;
    w.m.timer = w.cfg.first_pause;
    w.panels = [PANELS; MAX_OPENINGS];
    w.en.state = [st::FREE; MAX_ENEMIES];
    for i in 0..MAX_PLAYERS {
        if w.joined[i] != 0 {
            // SAFETY: `Stats` contiene solo numeri.
            w.stats[i] = unsafe { std::mem::zeroed() };
            spawn_player(w, i, true);
        }
    }
    remember(w);
}

pub fn begin_wave(w: &mut World, n: u32) {
    let players = w.joined.iter().sum::<u32>();
    w.m.wave = n;
    w.m.phase = phase::WAVE;
    w.m.to_spawn = wave_count(&w.cfg, n, players);
    w.m.spawn_t = 1.5;
    w.m.last_t = 0.0;
    for i in 0..MAX_PLAYERS {
        w.players[i].fixed = 0;
        if w.joined[i] != 0 && w.players[i].alive == 0 {
            spawn_player(w, i, false);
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
    heal(w);
    ground(w);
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

/// Salva la posizione dei nemici: serve a colpire ciò che il giocatore vedeva.
pub fn remember(w: &mut World) {
    let h = &mut w.hist[w.m.tick as usize % HISTORY];
    // Stesso arrotondamento degli snapshot (proto.ts): il server urta e colpisce esattamente ciò che si vede.
    let seen = |v: f32| ((v + 20.0) * 512.0 + 0.5).floor() / 512.0 - 20.0;
    h.x = w.en.x.map(seen);
    h.z = w.en.z.map(seen);
    h.yaw = w.en.yaw;
    h.hp = w.en.hp;
    h.state = w.en.state;
    h.generation = w.en.generation;
}

fn heal(w: &mut World) {
    for p in w.players.iter_mut().filter(|p| p.alive == life::UP && p.hp < w.cfg.hp) {
        p.heal -= DT;
        if p.heal <= 0.0 {
            p.hp = (p.hp + w.cfg.heal_rate * DT).min(w.cfg.hp);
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
            let (x, z) = (p.x, p.z);
            w.event(ev::DEAD, i as u32, 0, x, 1.0, z);
        }
    }
}

fn fall(w: &mut World, i: usize) {
    let alone = w.joined.iter().sum::<u32>() == 1;
    let c = w.cfg;
    let p = &mut w.players[i];
    p.alive = life::DOWN;
    p.auto = (alone && p.lives > 0) as u32;
    p.lives -= p.auto;
    p.down = if p.auto != 0 { c.solo_secs } else { c.down_secs };
    (p.vx, p.vz, p.running, p.run_out, p.fix, p.helping, p.help, p.help_t) = (0.0, 0.0, 0, 0.0, 0.0, 0, 0.0, 0.0);
    let (x, z, auto) = (p.x, p.z, p.auto);
    w.stats[i].downs += 1;
    w.event(ev::DOWN, i as u32, auto, x, 1.0, z);
}

/// `by`: chi lo ha rialzato, 255 se si è rialzato da solo.
pub fn rise(w: &mut World, i: usize, by: u32) {
    let c = w.cfg;
    let p = &mut w.players[i];
    p.alive = life::UP;
    p.hp = c.aid_hp;
    p.heal = c.heal_wait;
    p.safe = c.safe_secs;
    (p.down, p.help, p.help_t, p.auto) = (0.0, 0.0, 0.0, 0);
    let (x, z) = (p.x, p.z);
    w.event(ev::UP, i as u32, by, x, 1.0, z);
    // La scossa della batteria tampone fa largo intorno, da soli più che in compagnia.
    let (reach, push, stop) = if by == 255 { (4.5, 9.0, 1.6) } else { (2.2, 5.0, 0.7) };
    for e in 0..MAX_ENEMIES {
        let (dx, dz) = (w.en.x[e] - x, w.en.z[e] - z);
        let d = dx.hypot(dz).max(0.05);
        if w.en.state[e] >= st::CHASE && d < reach {
            w.en.vx[e] += dx / d * push;
            w.en.vz[e] += dz / d * push;
            w.en.stagger[e] = w.en.stagger[e].max(stop);
        }
    }
}

/// Al massimo un campo per tick: il costo resta piatto anche con quattro giocatori.
fn refresh_field(w: &mut World) {
    for _ in 0..MAX_PLAYERS {
        let i = w.m.field_next as usize % MAX_PLAYERS;
        w.m.field_next += 1;
        let p = w.players[i];
        if p.alive == life::UP && w.nav.goal[i] != nav::cell(p.x, p.z) as u32 {
            w.nav.flood(i, p.x, p.z);
            return;
        }
    }
}

fn run_match(w: &mut World) {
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
                if m.spawn_t <= 0.0 && (m.alive as usize) < MAX_ENEMIES {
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
            }
        }
        _ => {}
    }
}

fn spawn_enemy(w: &mut World) {
    let Some(e) = w.en.state.iter().position(|s| *s == st::FREE) else { return };
    let wave = w.m.wave as f32;
    let players = w.joined.iter().sum::<u32>().max(1) as f32;
    w.m.to_spawn -= 1;
    w.m.spawn_t = (w.cfg.gap * w.cfg.gap_decay.powf(wave - 1.0)).max(w.cfg.gap_min) / players.sqrt() * (0.7 + 0.6 * w.rand());

    // La quota di veloci cresce con le ondate; la composizione resta la stessa a parità di ondata.
    let run = ((wave - 3.0) * 0.12).clamp(0.0, 0.8);
    let jog = ((wave - 1.0) * 0.22).clamp(0.0, 1.0 - run);
    // Posto nella sequenza dell'ondata, sparpagliato: non arrivano tutti i veloci insieme.
    let mix = (w.m.to_spawn as f32 * 0.618_034).fract();
    let speed = if mix < run { w.cfg.run } else if mix < run + jog { w.cfg.jog } else { w.cfg.slow };
    let hp = wave_hp(&w.cfg, w.m.wave);
    let en = &mut w.en;
    en.hp[e] = hp;
    en.max[e] = hp;
    en.generation[e] = (en.generation[e] + 1) & 15;
    en.stagger[e] = 0.0;
    en.target[e] = u32::MAX;
    let vary = 0.92 + 0.16 * w.rand();
    w.en.speed[e] = speed * vary;
    place_outside(w, e);
}

fn place_outside(w: &mut World, e: usize) {
    // Due candidati a caso, si sceglie il meno affollato e più vicino a qualcuno.
    let mut best = (f32::MAX, 0);
    for _ in 0..2 {
        let n = w.map.open[..w.map.n_open as usize].iter().filter(|o| o.active != 0).count();
        let pick = ((w.rand() * n as f32) as usize).min(n.saturating_sub(1));
        let Some((o, g)) = w.map.open[..w.map.n_open as usize].iter().enumerate().filter(|(_, o)| o.active != 0).nth(pick) else { return };
        let queue = (0..MAX_ENEMIES).filter(|k| matches!(w.en.state[*k], st::OUTSIDE | st::TEAR) && w.en.open[*k] == o as u32).count();
        let near = w.players.iter().filter(|p| p.alive == life::UP).map(|p| (p.x - g.x).hypot(p.z - g.z)).fold(40.0, f32::min);
        let score = queue as f32 * 4.0 + near;
        if score < best.0 {
            best = (score, o);
        }
    }
    let o = best.1;
    let g = w.map.open[o];
    let back = 9.0 + 3.0 * w.rand();
    let side = (w.rand() - 0.5) * 8.0;
    let en = &mut w.en;
    en.open[e] = o as u32;
    en.state[e] = st::OUTSIDE;
    en.x[e] = g.x - g.nx * back + g.nz * side;
    en.z[e] = g.z - g.nz * back + g.nx * side;
    en.yaw[e] = (-g.nx).atan2(-g.nz);
    en.vx[e] = 0.0;
    en.vz[e] = 0.0;
    en.timer[e] = 0.0;
    en.check_t[e] = 0.0;
}

fn think(w: &mut World, e: usize) {
    let c = w.cfg;
    w.en.timer[e] -= DT;
    let g = w.map.open[w.en.open[e] as usize];
    let o = w.en.open[e] as usize;
    let (x, z) = (w.en.x[e], w.en.z[e]);
    if w.en.stagger[e] > 0.0 {
        w.en.stagger[e] -= DT;
        // Un colpo pesante interrompe l'attacco.
        if w.en.state[e] == st::WINDUP {
            w.en.state[e] = w.en.back[e];
        }
        if w.en.state[e] != st::CLIMB {
            drive(w, e, 0.0, 0.0, 5.0);
        }
        return;
    }
    match w.en.state[e] {
        st::OUTSIDE => {
            let depth = (g.x - x) * g.nx + (g.z - z) * g.nz; // metri ancora fuori
            let speed = w.en.speed[e].max(2.4); // fuori non si perde tempo
            // Prima arrivano al vetro, poi lo costeggiano fino all'ingresso: da dentro si vedono sfilare.
            let along = (x - g.x) * g.nz.abs() + (z - g.z) * g.nx.abs();
            let (goal, off) = if depth > 1.7 && along.abs() > g.half { (1.3, along) } else { (0.55 + along.abs().min(2.0) * 0.35, 0.0) };
            let (tx, tz) = (g.x - g.nx * goal + g.nz.abs() * off - x, g.z - g.nz * goal + g.nx.abs() * off - z);
            let l = tx.hypot(tz).max(0.01);
            face(w, e, tx, tz);
            drive(w, e, tx / l * speed, tz / l * speed, 6.0);
            let side = ((x - g.x) * g.nz + (z - g.z) * g.nx).abs();
            if depth < 0.95 && side < g.half + 0.2 {
                let busy = (0..MAX_ENEMIES).filter(|k| matches!(w.en.state[*k], st::TEAR | st::CLIMB) && w.en.open[*k] == o as u32).count();
                if w.panels[o] == 0 && !climbing(w, o) {
                    start_climb(w, e);
                } else if w.panels[o] > 0 && busy < TEARERS {
                    w.en.state[e] = st::TEAR;
                    w.en.timer[e] = c.tear_secs;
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
            if w.panels[o] <= 3 && near_player(w, x, z, c.reach).is_some() {
                windup(w, e, st::TEAR);
                return;
            }
            if w.en.timer[e] <= 0.0 {
                w.panels[o] -= 1;
                w.en.timer[e] = c.tear_secs;
                let left = w.panels[o];
                w.event(ev::TORN, o as u32, left, g.x, 1.4, g.z);
            }
        }
        st::CLIMB => {
            let f = 1.0 - (w.en.timer[e] / c.climb_secs).clamp(0.0, 1.0);
            let d = -0.6 + 1.5 * f;
            let side = ((w.en.check_x[e] - g.x) * g.nz.abs() + (w.en.check_z[e] - g.z) * g.nx.abs()).clamp(0.3 - g.half, g.half - 0.3);
            w.en.x[e] = g.x + g.nx * d + g.nz.abs() * side;
            w.en.z[e] = g.z + g.nz * d + g.nx.abs() * side;
            if w.en.timer[e] <= 0.0 {
                w.en.state[e] = st::CHASE;
                w.en.check_t[e] = 0.0;
            }
        }
        st::CHASE => chase(w, e),
        st::WINDUP => {
            let i = w.en.target[e] as usize;
            if i < MAX_PLAYERS {
                let (dx, dz) = (w.players[i].x - x, w.players[i].z - z);
                face(w, e, dx, dz);
                if w.en.timer[e] <= 0.0 {
                    if dx.hypot(dz) < c.reach && w.players[i].alive == life::UP {
                        strike(w, i, x, z);
                    }
                    w.en.state[e] = st::RECOVER;
                    w.en.timer[e] = c.recover;
                }
            } else {
                w.en.state[e] = w.en.back[e];
            }
            drive(w, e, 0.0, 0.0, 7.0);
        }
        _ => {
            drive(w, e, 0.0, 0.0, 7.0);
            if w.en.timer[e] <= 0.0 {
                w.en.state[e] = w.en.back[e];
                w.en.timer[e] = c.tear_secs;
            }
        }
    }
}

fn climbing(w: &World, o: usize) -> bool {
    (0..MAX_ENEMIES).any(|k| w.en.state[k] == st::CLIMB && w.en.open[k] == o as u32 && w.en.timer[k] > w.cfg.climb_secs * 0.45)
}

fn start_climb(w: &mut World, e: usize) {
    w.en.state[e] = st::CLIMB;
    w.en.timer[e] = w.cfg.climb_secs;
    w.en.check_x[e] = w.en.x[e];
    w.en.check_z[e] = w.en.z[e];
    w.en.vx[e] = 0.0;
    w.en.vz[e] = 0.0;
}

fn near_player(w: &World, x: f32, z: f32, r: f32) -> Option<usize> {
    (0..MAX_PLAYERS).find(|i| w.players[*i].alive == life::UP && (w.players[*i].x - x).hypot(w.players[*i].z - z) < r)
}

fn windup(w: &mut World, e: usize, back: u32) {
    if let Some(i) = near_player(w, w.en.x[e], w.en.z[e], w.cfg.reach) {
        w.en.target[e] = i as u32;
    }
    w.en.back[e] = back;
    w.en.check_t[e] = 0.0;
    w.en.state[e] = st::WINDUP;
    w.en.timer[e] = w.cfg.windup;
    let (x, z) = (w.en.x[e], w.en.z[e]);
    w.event(ev::WINDUP, e as u32, 0, x, 1.5, z);
}

fn strike(w: &mut World, i: usize, x: f32, z: f32) {
    let c = w.cfg;
    if w.m.god != 0 || w.players[i].safe > 0.0 {
        return;
    }
    let p = &mut w.players[i];
    p.hp = (p.hp - c.hit).max(0.0);
    p.heal = c.heal_wait;
    let (hp, dead) = (p.hp as u32, p.hp <= 0.0);
    w.stats[i].hurts += 1;
    w.event(ev::HURT, i as u32, hp, x, 1.3, z);
    if dead {
        fall(w, i);
    }
}

fn chase(w: &mut World, e: usize) {
    let (x, z) = (w.en.x[e], w.en.z[e]);
    // Le decisioni costose dieci volte al secondo, sfasate tra i nemici.
    if (w.m.tick as usize + e).is_multiple_of(6) {
        let cur = w.en.target[e] as usize;
        let score = |i: usize| if w.players[i].alive == life::UP { w.nav.cost(i, x, z) as f32 } else { f32::MAX };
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
            w.en.direct[e] = ((p.x - x).hypot(p.z - z) < 7.0 && ray::clear(&w.map, x, z, p.x, p.z, BODY)) as u32;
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
    if d < w.cfg.reach * 0.78 && w.en.direct[e] != 0 {
        windup(w, e, st::CHASE);
        return;
    }
    let (ux, uz) = if w.en.direct[e] != 0 { (dx / d, dz / d) } else { w.nav.dir(i, x, z) };
    let s = w.en.speed[e];
    face(w, e, ux, uz);
    drive(w, e, ux * s, uz * s, 9.0);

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
    let solid = |s: u32| s != st::FREE && s != st::CLIMB;
    for a in 0..MAX_ENEMIES {
        if !solid(en.state[a]) {
            continue;
        }
        for b in a + 1..MAX_ENEMIES {
            // Chi è dentro e chi è fuori non si spingono attraverso il muro.
            if !solid(en.state[b]) || (en.state[a] < st::CHASE) != (en.state[b] < st::CHASE) {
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
            st::CHASE | st::WINDUP | st::RECOVER if w.en.back[e] != st::TEAR || w.en.state[e] == st::CHASE => {
                let (mut x, mut z) = (w.en.x[e], w.en.z[e]);
                for p in w.players.iter().filter(|p| p.alive == life::UP) {
                    let (dx, dz) = (x - p.x, z - p.z);
                    let d = dx.hypot(dz);
                    if d < 0.75 && d > 1e-3 {
                        x += dx / d * (0.75 - d) * 0.5;
                        z += dz / d * (0.75 - d) * 0.5;
                    }
                }
                // Per chi è già dentro le finestre sono chiuse: una spinta non deve ricacciarlo nel vano, dove non c'è strada.
                player::collide(&w.map, &mut x, &mut z, BODY, true);
                w.en.x[e] = x;
                w.en.z[e] = z;
            }
            _ => {}
        }
    }
}
