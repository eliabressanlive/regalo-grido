//! Granate festive («Palline esplosive»): cottura, rimbalzi 3D, esplosione e danni.

use crate::*;

const RADIUS: f32 = 0.08;
const REST_FLOOR: f32 = 0.42;
const REST_WALL: f32 = 0.52;
const FRIC_FLOOR: f32 = 0.84;
const FRIC_WALL: f32 = 0.88;
const STOP_VY: f32 = 1.2;
const BOUNCE_MIN: f32 = 1.4;
const BOUNCE_CD: f32 = 0.09;

pub fn reset(w: &mut World) {
    // SAFETY: `Grenade` contiene solo numeri: tutti zeri è un valore valido.
    w.grenades = unsafe { std::mem::zeroed() };
}

#[allow(clippy::too_many_arguments)]
pub fn spawn(w: &mut World, owner: usize, x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, fuse: f32) {
    let slot = (0..MAX_GRENADES)
        .find(|&k| w.grenades[k].fuse <= 0.0)
        .unwrap_or_else(|| (0..MAX_GRENADES).min_by(|&a, &b| w.grenades[a].fuse.total_cmp(&w.grenades[b].fuse)).unwrap_or(0));
    w.grenade_seq = (w.grenade_seq + 1) & 0x7f;
    if w.grenade_seq == 0 {
        w.grenade_seq = 1;
    }
    let dmg = if mode::is_dm(w.m.mode) { w.cfg.dm_grenade_dmg } else { w.cfg.grenade_dmg };
    let radius = if mode::is_dm(w.m.mode) { w.cfg.dm_grenade_radius } else { w.cfg.grenade_radius };
    w.grenades[slot] = Grenade {
        x, y, z, vx, vy, vz, fuse: fuse.max(DT), owner: owner as u32, id: w.grenade_seq, bounce_cd: 0.0,
        kind: 0, dmg, radius,
    };
}

#[allow(clippy::too_many_arguments)]
pub fn spawn_rocket(w: &mut World, owner: usize, x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, radius: f32, dmg: f32) {
    let slot = (0..MAX_GRENADES)
        .find(|&k| w.grenades[k].fuse <= 0.0)
        .unwrap_or_else(|| (0..MAX_GRENADES).min_by(|&a, &b| w.grenades[a].fuse.total_cmp(&w.grenades[b].fuse)).unwrap_or(0));
    w.grenade_seq = (w.grenade_seq + 1) & 0x7f;
    if w.grenade_seq == 0 {
        w.grenade_seq = 1;
    }
    w.grenades[slot] = Grenade {
        x, y, z, vx, vy, vz, fuse: 3.2, owner: owner as u32, id: w.grenade_seq, bounce_cd: 0.0,
        kind: 1, dmg, radius,
    };
}

pub fn tick(w: &mut World) {
    if w.m.authority == 0 {
        return;
    }
    let h = DT * 0.5;
    for k in 0..MAX_GRENADES {
        if w.grenades[k].fuse <= 0.0 {
            continue;
        }
        let mut g = w.grenades[k];
        g.fuse -= DT;
        g.bounce_cd = (g.bounce_cd - DT).max(0.0);

        if g.kind == 1 {
            // Razzo dritto senza gravità: esplode al primo urto con muri, pavimenti, soffitti o nemici.
            let mut hit = g.fuse <= 0.0;
            let mut direct = None;
            for _ in 0..2 {
                if hit {
                    break;
                }
                let spd = (g.vx * g.vx + g.vy * g.vy + g.vz * g.vz).sqrt().max(0.01);
                let d = [g.vx / spd, g.vy / spd, g.vz / spd];
                let step = spd * h;
                let wall = ray::map(&w.map, [g.x, g.y, g.z], d, step + 0.14);
                if wall <= step + 0.12 {
                    let t = (wall - 0.08).max(0.0);
                    g.x += d[0] * t;
                    g.y += d[1] * t;
                    g.z += d[2] * t;
                    hit = true;
                    break;
                }
                g.x += g.vx * h;
                g.y += g.vy * h;
                g.z += g.vz * h;
                let top = site::roof(&w.map, g.z).0 - 0.08;
                if g.y <= 0.08 || g.y >= top {
                    g.y = g.y.clamp(0.08, top);
                    hit = true;
                    break;
                }
                if mode::is_dm(w.m.mode) {
                    for p_idx in 0..MAX_PLAYERS {
                        if is_ally(w, g.owner as usize, p_idx) || w.players[p_idx].alive != life::UP {
                            continue;
                        }
                        let p = w.players[p_idx];
                        if g.y >= p.y - 0.1 && g.y <= p.y + 1.85 && (g.x - p.x).hypot(g.z - p.z) <= 0.45 {
                            hit = true;
                            direct = Some(p_idx);
                            break;
                        }
                    }
                } else {
                    for e in 0..MAX_ENEMIES {
                        if w.en.state[e] == st::FREE {
                            continue;
                        }
                        let (ex, ey, ez) = (w.en.x[e], w.en.y[e], w.en.z[e]);
                        let rad = if w.en.kind[e] == kind::ZAMPOGNARO { 0.62 } else { 0.45 };
                        let top = if w.en.kind[e] == kind::ZAMPOGNARO { 2.2 } else { 1.9 };
                        if g.y >= ey - 0.1 && g.y <= ey + top && (g.x - ex).hypot(g.z - ez) <= rad {
                            hit = true;
                            break;
                        }
                    }
                }
            }
            if hit {
                g.fuse = 0.0;
                w.grenades[k] = g;
                let rocket_src = (1..MAX_WEAPONS).find(|&id| w.weapons[id].rocket > 0.0).unwrap_or(9) as u32;
                detonate_at(w, g.owner as usize, g.x, g.y, g.z, g.radius, g.dmg, 3.2, 45.0, rocket_src, direct);
            } else {
                w.grenades[k] = g;
            }
            continue;
        }

        g.vy -= site::GRAVITY * DT;

        let mut bounced = 0.0f32;
        for _ in 0..2 {
            g.x += g.vx * h;
            g.y += g.vy * h;
            g.z += g.vz * h;

            // Pavimento e scale.
            if site::on_stairs(&w.map, g.x, g.z) {
                let fl = (g.z < w.map.stairs.mid) as u32;
                let gy = site::ground(&w.map, g.x, g.z, fl);
                if g.y < gy + RADIUS && g.vy <= 0.0 && g.y > gy - 0.6 {
                    g.y = gy + RADIUS;
                    bounced = bounced.max(-g.vy);
                    if g.vy.abs() < STOP_VY {
                        g.vy = 0.0;
                        g.vx *= 1.0 - 4.5 * h;
                        g.vz *= 1.0 - 4.5 * h;
                    } else {
                        g.vy = -g.vy * REST_FLOOR;
                        g.vx *= FRIC_FLOOR;
                        g.vz *= FRIC_FLOOR;
                    }
                }
            } else if g.y < RADIUS {
                g.y = RADIUS;
                bounced = bounced.max(-g.vy);
                if g.vy.abs() < STOP_VY {
                    g.vy = 0.0;
                    g.vx *= 1.0 - 4.5 * h;
                    g.vz *= 1.0 - 4.5 * h;
                } else {
                    g.vy = -g.vy * REST_FLOOR;
                    g.vx *= FRIC_FLOOR;
                    g.vz *= FRIC_FLOOR;
                }
            }

            // Tetto: si rimbalza lungo la falda, inclinata verso z.
            let (roof, slope) = site::roof(&w.map, g.z);
            let len = (1.0 + slope * slope).sqrt();
            let (ny, nz) = (-1.0 / len, slope / len);
            let pen = RADIUS - (roof - g.y) / len;
            let vn = g.vy * ny + g.vz * nz;
            if pen > 0.0 && vn < 0.0 {
                g.y += ny * pen;
                g.z += nz * pen;
                bounced = bounced.max(-vn);
                g.vx *= FRIC_FLOOR;
                g.vy = (g.vy - vn * ny) * FRIC_FLOOR - vn * REST_FLOOR * ny;
                g.vz = (g.vz - vn * nz) * FRIC_FLOOR - vn * REST_FLOOR * nz;
            }

            // Volumi che fermano i proiettili (muri, solai, soffitti, scrivanie, varchi chiusi).
            for b in &w.map.boxes[..w.map.n_boxes as usize] {
                if b.flags & BULLET == 0 {
                    continue;
                }
                let cx = g.x.clamp(b.x1, b.x2);
                let cy = g.y.clamp(b.y1, b.y2);
                let cz = g.z.clamp(b.z1, b.z2);
                let (dx, dy, dz) = (g.x - cx, g.y - cy, g.z - cz);
                let d2 = dx * dx + dy * dy + dz * dz;
                if d2 >= RADIUS * RADIUS {
                    continue;
                }
                let (nx, ny, nz, pen) = if d2 > 1e-10 {
                    let d = d2.sqrt();
                    (dx / d, dy / d, dz / d, RADIUS - d)
                } else {
                    let sides = [g.x - b.x1, b.x2 - g.x, g.y - b.y1, b.y2 - g.y, g.z - b.z1, b.z2 - g.z];
                    let min = sides.iter().copied().fold(f32::MAX, f32::min);
                    if min == sides[0] {
                        (-1.0, 0.0, 0.0, min + RADIUS)
                    } else if min == sides[1] {
                        (1.0, 0.0, 0.0, min + RADIUS)
                    } else if min == sides[2] {
                        (0.0, -1.0, 0.0, min + RADIUS)
                    } else if min == sides[3] {
                        (0.0, 1.0, 0.0, min + RADIUS)
                    } else if min == sides[4] {
                        (0.0, 0.0, -1.0, min + RADIUS)
                    } else {
                        (0.0, 0.0, 1.0, min + RADIUS)
                    }
                };
                g.x += nx * pen;
                g.y += ny * pen;
                g.z += nz * pen;
                let vn = g.vx * nx + g.vy * ny + g.vz * nz;
                if vn < 0.0 {
                    bounced = bounced.max(-vn);
                    let horiz = ny.abs() > 0.7;
                    if horiz && ny > 0.7 && -vn < STOP_VY {
                        g.vy = 0.0;
                        g.vx *= 1.0 - 4.5 * h;
                        g.vz *= 1.0 - 4.5 * h;
                    } else {
                        let rest = if horiz { REST_FLOOR } else { REST_WALL };
                        let fric = if horiz { FRIC_FLOOR } else { FRIC_WALL };
                        let (tx, ty, tz) = (g.vx - vn * nx, g.vy - vn * ny, g.vz - vn * nz);
                        g.vx = tx * fric - vn * rest * nx;
                        g.vy = ty * fric - vn * rest * ny;
                        g.vz = tz * fric - vn * rest * nz;
                    }
                }
            }
        }

        if bounced > BOUNCE_MIN && g.bounce_cd <= 0.0 {
            g.bounce_cd = BOUNCE_CD;
            w.event(ev::BOUNCE, k as u32, 0, g.x, g.y, g.z);
        }

        if g.fuse <= 0.0 {
            g.fuse = 0.0;
            w.grenades[k] = g;
            detonate(w, g.owner as usize, g.x, g.y, g.z);
        } else {
            w.grenades[k] = g;
        }
    }
}

pub fn detonate(w: &mut World, owner: usize, x: f32, y: f32, z: f32) {
    let c = w.cfg;
    let (radius, dmg) = if mode::is_dm(w.m.mode) { (c.dm_grenade_radius, c.dm_grenade_dmg) } else { (c.grenade_radius, c.grenade_dmg) };
    detonate_at(w, owner, x, y, z, radius, dmg, c.grenade_self_radius, c.grenade_self_dmg, 21, None);
}

/// `direct`: in PvP, il giocatore preso in pieno dal razzo.
#[allow(clippy::too_many_arguments)]
pub fn detonate_at(w: &mut World, owner: usize, x: f32, y: f32, z: f32, radius: f32, base_dmg: f32, self_radius: f32, self_dmg: f32, source: u32, direct: Option<usize>) {
    w.event(ev::BOOM, owner as u32, (radius * 10.0) as u32, x, y, z);
    let o = [x, y + 0.15, z];
    let r = radius.max(0.1);
    let c = w.cfg;

    if mode::is_dm(w.m.mode) {
        for k in 0..MAX_PLAYERS {
            if is_ally(w, owner, k) || w.players[k].alive != life::UP {
                continue;
            }
            if direct == Some(k) {
                enemy::hurt_player(w, owner, k, c.dm_rocket_direct.max(base_dmg), false, source, x, z);
                continue;
            }
            let p = w.players[k];
            let (dx, dy, dz) = (p.x - o[0], p.y + 0.9 - o[1], p.z - o[2]);
            let d = (dx * dx + dy * dy + dz * dz).sqrt();
            if d > r {
                continue;
            }
            let clear = |ty: f32| {
                let v = [p.x - o[0], ty - o[1], p.z - o[2]];
                let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(0.05);
                ray::map(&w.map, o, v.map(|a| a / l), l) >= l - 0.15
            };
            if d >= 0.6 && !clear(p.y + 0.9) && !clear(p.y + 1.5) {
                continue;
            }
            let falloff = 1.0 - (d / r) * 0.75;
            let dmg = base_dmg * falloff;
            if dmg >= 1.0 {
                enemy::hurt_player(w, owner, k, dmg, false, source, x, z);
            }
        }
    } else {
        for e in 0..MAX_ENEMIES {
            if w.en.state[e] == st::FREE {
                continue;
            }
            let (ex, ey, ez) = (w.en.x[e], w.en.y[e], w.en.z[e]);
            let (dx, dy, dz) = (ex - o[0], ey + 1.0 - o[1], ez - o[2]);
            let d = (dx * dx + dy * dy + dz * dz).sqrt();
            if d > r {
                continue;
            }
            let clear = |ty: f32| {
                let v = [ex - o[0], ty - o[1], ez - o[2]];
                let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(0.05);
                ray::map(&w.map, o, v.map(|a| a / l), l) >= l - 0.15
            };
            if d >= 0.6 && !clear(ey + 1.0) && !clear(ey + 1.5) {
                continue;
            }
            let falloff = 1.0 - (d / r) * 0.75;
            let dmg = base_dmg * falloff;
            let resist = if w.en.kind[e] == kind::ZAMPOGNARO { 0.45 } else { 1.0 };
            let l = (ex - x).hypot(ez - z).max(0.1);
            w.en.vx[e] += (ex - x) / l * 7.5 * falloff * resist;
            w.en.vz[e] += (ez - z) / l * 7.5 * falloff * resist;
            w.en.stagger[e] = w.en.stagger[e].max(0.85 * falloff * resist);
            let dmg = if w.site.insta_t > 0.0 { dmg.max(w.en.hp[e] + 1.0) } else { dmg };
            w.en.hp[e] -= dmg;
            let killed = w.en.hp[e] <= 0.0;
            let mult = site::mult(w);
            let mut gain = 0u32;
            if owner < MAX_PLAYERS {
                gain = c.k_hit as u32 * mult;
                let s = &mut w.stats[owner];
                s.k_hits += gain;
                if killed {
                    let k = c.k_kill as u32 * mult;
                    gain += k;
                    s.kills += 1;
                    s.k_kills += k;
                }
                w.players[owner].kwh += gain;
            }
            let (was_state, floor) = (w.en.state[e], w.en.floor[e]);
            w.event(ev::HIT, owner as u32, (killed as u32) << 1 | gain << 8 | (e as u32) << 24, ex, ey + 1.1, ez);
            if killed {
                w.en.state[e] = st::FREE;
                site::maybe_drop(w, ex, ey, ez, floor, was_state);
            }
        }
    }

    // Danno a chi la lancia/spara (in cooperativa mai ai compagni; in Deathmatch gli altri sono già stati colpiti sopra).
    if owner < MAX_PLAYERS && w.players[owner].alive == life::UP && self_dmg > 0.0 {
        let p = w.players[owner];
        let self_r = self_radius.max(0.1);
        let (dx, dy, dz) = (p.x - o[0], p.y + 0.9 - o[1], p.z - o[2]);
        let d = (dx * dx + dy * dy + dz * dz).sqrt();
        if d < self_r {
            let clear = |ty: f32| {
                let v = [p.x - o[0], ty - o[1], p.z - o[2]];
                let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(0.05);
                ray::map(&w.map, o, v.map(|a| a / l), l) >= l - 0.15
            };
            if d < 0.6 || clear(p.y + 0.9) || clear(p.y + 1.5) {
                let dmg = self_dmg * (1.0 - d / self_r);
                if dmg >= 1.0 {
                    if mode::is_dm(w.m.mode) {
                        enemy::hurt_player(w, owner, owner, dmg, false, source, x, z);
                    } else {
                        enemy::strike_dmg(w, owner, x, z, dmg);
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ready() -> Box<World> {
        let mut w = crate::tests::test_world();
        enemy::join(&mut w, 0);
        enemy::start_match(&mut w, 1);
        w.m.phase = phase::WAVE;
        w.m.wave = 1;
        w.m.to_spawn = 0;
        w
    }

    #[test]
    fn cook_throw_bounce_and_explode_kills_enemies() {
        let mut w = ready();
        w.en.state[0] = st::CHASE;
        (w.en.x[0], w.en.y[0], w.en.z[0]) = (15.0, 0.0, 12.0);
        (w.en.hp[0], w.en.max[0]) = (300.0, 300.0);
        w.players[0].safe = 0.0;
        let kwh_before = w.players[0].kwh;
        let g_before = w.players[0].grenades;
        assert_eq!(g_before, 2);

        // Cook for 0.5 s holding G, aiming low: thrown level it bounces back off the sill and stops 3.5 m short.
        w.cmd[0] = Cmd { buttons: btn::GRENADE, yaw: 0, pitch: -5000, view: 0 };
        for _ in 0..30 {
            player::step(&mut w, 0);
        }
        assert!(w.players[0].cook > 2.9 && w.players[0].cook < 3.1, "cook = {}", w.players[0].cook);

        // Release G to throw toward north wall (-Z).
        w.cmd[0].buttons = 0;
        player::step(&mut w, 0);
        assert_eq!(w.players[0].grenades, 1);
        assert!(w.grenades[0].fuse > 2.9 && w.grenades[0].fuse < 3.1);

        let (mut saw_throw, mut saw_bounce, mut saw_boom) = (false, false, false);
        for _ in 0..240 {
            enemy::tick(&mut w);
            for e in &w.events[..w.event_n as usize] {
                match e.kind {
                    ev::THROW => saw_throw = true,
                    ev::BOUNCE => saw_bounce = true,
                    ev::BOOM => saw_boom = true,
                    _ => {}
                }
            }
            w.event_n = 0;
            if saw_boom {
                break;
            }
        }
        assert!(saw_throw && saw_bounce && saw_boom, "throw={saw_throw} bounce={saw_bounce} boom={saw_boom}");
        assert_eq!(w.en.state[0], st::FREE, "il nemico deve essere eliminato dall'esplosione");
        assert_eq!(w.players[0].kwh - kwh_before, 58, "8 colpo + 50 uccisione");
    }

    #[test]
    fn a_rocket_kills_who_it_hits_and_only_wounds_who_is_near() {
        for (m, team) in [(mode::DEATHMATCH, 1), (mode::TEAM_DEATHMATCH, 1), (mode::GUN_GAME, 1)] {
            let mut w = crate::tests::test_world();
            w.m.mode = m;
            for i in 0..3 {
                enemy::join(&mut w, i);
            }
            enemy::start_match(&mut w, 1);
            w.players[1].team = team;
            w.players[2].team = team;
            for (i, x, z) in [(0, 15.0, 19.0), (1, 15.0, 13.0), (2, 16.5, 13.0)] {
                (w.players[i].x, w.players[i].z, w.players[i].y, w.players[i].hp) = (x, z, 0.0, 100.0);
            }
            // Ai piedi, il punto del corpo dove l'esplosione da sola toglierebbe meno.
            spawn_rocket(&mut w, 0, 15.0, 0.3, 17.0, 0.0, 0.0, -26.0, 4.2, 98.0);
            for _ in 0..30 {
                tick(&mut w);
            }
            assert_eq!(w.players[1].alive, life::DEAD, "preso in pieno, modalità {m}");
            assert!(w.players[2].alive == life::UP && w.players[2].hp < 60.0, "chi è a un metro e mezzo resta ferito: {}", w.players[2].hp);
            assert_eq!(w.stats[0].kills, 1);
        }
    }

    #[test]
    fn the_blast_fades_with_distance_and_stops_at_its_radius() {
        let mut w = ready();
        // Alla quota del busto (1 m), così la distanza è solo quella in pianta.
        for (e, d) in [1.0f32, 3.5, 5.2].into_iter().enumerate() {
            w.en.state[e] = st::CHASE;
            (w.en.x[e], w.en.z[e], w.en.hp[e], w.en.max[e]) = (11.0 + d, 12.0, 300.0, 300.0);
        }
        detonate(&mut w, 0, 11.0, 0.85, 12.0);
        assert_eq!(w.en.state[0], st::FREE, "a 1 m: 357 danni");
        assert_eq!(w.en.state[1], st::CHASE);
        assert!((w.en.hp[1] - 100.5).abs() < 0.1, "a 3,5 m: 199,5 danni, resta {}", w.en.hp[1]);
        assert_eq!(w.en.hp[2], 300.0, "oltre 5 m niente");
    }

    #[test]
    fn the_pitched_roof_stops_shots_and_bounces_grenades() {
        let mut w = ready();
        // Due navate da 10 m: gronda a 7 m, colmo a 9 m in z = 15 e in z = 25.
        w.map.roof[0] = Nave { z1: 10.0, z2: 20.0, eave: 7.0, slope: 0.4 };
        w.map.roof[1] = Nave { z1: 20.0, z2: 30.0, eave: 7.0, slope: 0.4 };
        for (z, high) in [(10.5f32, 7.2f32), (15.0, 9.0), (19.0, 7.4), (24.0, 8.6)] {
            assert!((site::roof(&w.map, z).0 - high).abs() < 1e-3);
            let up = ray::map(&w.map, [12.0, 5.0, z], [0.0, 1.0, 0.0], 50.0);
            assert!((up - (high - 5.0)).abs() < 1e-3, "in su da z = {z}: {up}");
        }
        // Di sbieco da una navata all'altra, passando sotto la gronda in mezzo.
        let (dy, dz) = (0.3f32.sin(), 0.3f32.cos());
        let t = ray::map(&w.map, [12.0, 5.0, 18.0], [0.0, dy, dz], 50.0);
        let (y, z) = (5.0 + dy * t, 18.0 + dz * t);
        assert!(z > 20.0 && (y - site::roof(&w.map, z).0).abs() < 1e-3, "tocca il tetto a y = {y}, z = {z}");
        // Una granata lanciata contro la falda resta sempre sotto.
        w.grenades[0] = Grenade { x: 12.0, y: 6.0, z: 13.0, vx: 1.0, vy: 14.0, vz: 3.0, fuse: 2.0, owner: 0, id: 1, bounce_cd: 0.0, kind: 0, dmg: 0.0, radius: 1.0 };
        let mut high = 0.0f32;
        for _ in 0..90 {
            tick(&mut w);
            let g = w.grenades[0];
            high = high.max(g.y);
            assert!(g.y <= site::roof(&w.map, g.z).0, "sopra il tetto: {} a z = {}", g.y, g.z);
        }
        assert!(high > 7.0, "non è mai arrivata in alto: {high}");
    }

    #[test]
    fn overcook_damages_owner_but_never_teammates() {
        let mut w = ready();
        enemy::join(&mut w, 1);
        w.players[0].safe = 0.0;
        w.players[1].safe = 0.0;
        (w.players[0].x, w.players[0].z) = (15.0, 15.0);
        (w.players[1].x, w.players[1].z) = (15.5, 15.0);
        w.cmd[0] = Cmd { buttons: btn::GRENADE, yaw: 0, pitch: 0, view: 0 };
        for _ in 0..((w.cfg.grenade_fuse / DT) as usize + 5) {
            player::step(&mut w, 0);
        }
        assert_eq!(w.players[0].grenades, 1);
        assert!(w.players[0].hp < 100.0, "chi cuoce troppo si ferisce: hp={}", w.players[0].hp);
        assert_eq!(w.players[1].hp, 100.0, "i compagni non subiscono fuoco amico");
    }

    #[test]
    fn wallbuy_refills_grenades_and_waves_add_two() {
        let mut w = ready();
        let pk = w.map.n_points as usize;
        w.map.points[pk] = Point { x: 10.2, z: 15.0, nx: 1.0, nz: 0.0, floor: 0, kind: 6, arg: 0, room: 0 };
        w.map.n_points += 1;
        w.players[0].grenades = 0;
        w.players[0].kwh = 100;
        (w.players[0].x, w.players[0].z, w.players[0].prev) = (10.9, 15.0, 0);
        w.cmd[0] = Cmd { buttons: btn::USE, yaw: 16384, pitch: 0, view: 0 };
        player::step(&mut w, 0);
        assert_eq!(w.players[0].grenades, 0, "senza abbastanza kWh non si compra");

        w.players[0].kwh = 400;
        w.players[0].prev = 0;
        player::step(&mut w, 0);
        assert_eq!((w.players[0].grenades, w.players[0].kwh), (4, 150));

        // Già pieno: non spende altri kWh.
        w.players[0].prev = 0;
        player::step(&mut w, 0);
        assert_eq!((w.players[0].grenades, w.players[0].kwh), (4, 150));

        // Nuova ondata: +2, con tetto a 4.
        w.players[0].grenades = 1;
        enemy::begin_wave(&mut w, 2);
        assert_eq!(w.players[0].grenades, 3);
        enemy::begin_wave(&mut w, 3);
        assert_eq!(w.players[0].grenades, 4);
    }

    #[test]
    fn going_down_while_cooking_drops_live_grenade() {
        let mut w = ready();
        enemy::join(&mut w, 1);
        w.players[0].safe = 0.0;
        (w.players[0].x, w.players[0].z) = (15.0, 15.0);
        w.cmd[0] = Cmd { buttons: btn::GRENADE, yaw: 0, pitch: 0, view: 0 };
        for _ in 0..30 {
            player::step(&mut w, 0);
        }
        assert!(w.players[0].cook > 2.9);
        enemy::strike_dmg(&mut w, 0, 15.0, 14.0, 200.0);
        assert_eq!(w.players[0].alive, life::DOWN);
        assert_eq!(w.players[0].cook, 0.0);
        assert_eq!(w.players[0].grenades, 1);
        assert!(w.grenades[0].fuse > 2.9, "la granata resta accesa a terra");
    }
}
