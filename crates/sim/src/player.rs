//! Un giocatore, un comando alla volta. Gira identico su server e client: è la predizione.

use crate::*;
use std::f32::consts::{FRAC_1_SQRT_2, TAU};

pub const SWAP_SECS: f32 = 0.45;
/// Un clic arrivato poco prima che l'arma sia pronta vale lo stesso.
const CLICK_MEMORY: f32 = 0.12;
/// Riavvolgimento massimo per colpire: 200 ms.
const MAX_REWIND: u32 = 12;
/// Per camminare tra i Brinati vale invece tutta la storia: il client ha urtato quelli che vedeva, anche se il comando arriva tardi.
const MAX_WALK_REWIND: u32 = HISTORY as u32 - 2;
pub const USE_RANGE: f32 = 1.7;
/// La torcia come causa di un'uccisione (`ev::DEAD`): i numeri fino a 15 sono le armi.
pub const TORCH: u32 = 20;
/// Tiene vivo il rialzo tra un comando e l'altro, anche se la rete ne perde qualcuno.
const AID_MEMORY: f32 = 0.25;

pub fn step(w: &mut World, i: usize) {
    w.shot_n = 0;
    let cmd = w.cmd[i];
    let mut p = w.players[i];
    p.yaw = cmd.yaw & 0xffff;
    p.pitch = cmd.pitch.clamp(-16384, 16384);
    if p.alive == life::DEAD {
        p.prev = cmd.buttons;
        w.players[i] = p;
        return;
    }
    p.slow = (p.slow - DT).max(0.0);
    if w.m.authority != 0 {
        rewind(w, cmd.view, MAX_WALK_REWIND);
    }
    let b = cmd.buttons;
    let pressed = b & !p.prev;
    p.prev = b;

    if on_foot(w, &p, cmd.view) {
        // Uno per pressione: tenere il tasto non fa rimbalzare. Chi rialza un collega resta dov'è.
        // Saltare da accovacciato o in scivolata interrompe subito la scivolata e rialza in aria.
        if pressed & btn::JUMP != 0 && p.air == 0 && p.helping == 0 && p.stamina >= w.cfg.jump_cost {
            p.vy = (2.0 * site::GRAVITY * w.cfg.jump_h).sqrt();
            p.stamina -= w.cfg.jump_cost;
            p.air = 1;
            p.slide_t = 0.0;
        }
        walk(w, &mut p, b, pressed);
    } else {
        (p.vx, p.vz, p.running, p.run_out, p.crouch, p.slide_t, p.slide_cd) = (0.0, 0.0, 0, 0.0, 0.0, 0.0, 0.0);
    }
    site::stand(&w.map, &mut p);
    if w.m.authority != 0 && cmd.view < w.m.tick.saturating_sub(MAX_REWIND) * 16 {
        rewind(w, cmd.view, MAX_REWIND);
    }
    act(w, i, &mut p, b, pressed);
    w.players[i] = p;
}

/// Cadute e rialzi li decide il server, e il client li scopre con comandi già in volo. Per il movimento valgono quindi
/// da quando il comando li vede: chi cade fa ancora quei passi, chi è rialzato li aspetta, e la previsione non sbaglia.
/// Il server concede al massimo mezzo secondo.
fn on_foot(w: &World, p: &Player, view: u32) -> bool {
    let unseen = view < p.life_at * 16 && (w.m.authority == 0 || w.m.tick < p.life_at + HISTORY as u32);
    (p.alive == life::UP) != unseen
}

fn walk(w: &World, p: &mut Player, b: u32, pressed: u32) {
    let c = &w.cfg;
    p.slide_cd = (p.slide_cd - DT).max(0.0);
    let axis = |pos: u32, neg: u32| ((b & pos != 0) as i32 - (b & neg != 0) as i32) as f32;
    let (mut f, mut r) = (axis(btn::FWD, btn::BACK), axis(btn::RIGHT, btn::LEFT));
    if f != 0.0 && r != 0.0 {
        f *= FRAC_1_SQRT_2;
        r *= FRAC_1_SQRT_2;
    }

    let crouch_pressed = pressed & btn::CROUCH != 0;
    let crouch_held = b & btn::CROUCH != 0;
    let hor_spd = p.vx.hypot(p.vz);
    // Scivolata (slide): premere accovacciati mentre si scatta a terra con slancio e fiato.
    if crouch_pressed
        && p.running != 0
        && p.air == 0
        && p.helping == 0
        && p.slide_t <= 0.0
        && p.slide_cd <= 0.0
        && p.slow <= 0.0
        && p.stamina >= c.slide_cost * 0.5
        && hor_spd >= c.walk * 1.15
    {
        p.slide_x = p.vx / hor_spd;
        p.slide_z = p.vz / hor_spd;
        p.slide_t = c.slide_secs.max(0.15);
        p.slide_cd = p.slide_t + 0.45;
        p.stamina = (p.stamina - c.slide_cost).max(0.0);
        p.running = 0;
        p.run_out = 0.0;
    }

    // Scatto: iniziare a scattare da accovacciato (senza appena premere accovacciati) rialza automaticamente.
    let can_sprint = b & btn::SPRINT != 0 && f > 0.0 && b & (btn::FIRE | btn::AIM) == 0 && p.melee <= 0.0 && p.cook == 0.0 && p.helping == 0;
    let wants_sprint = p.slide_t <= 0.0 && can_sprint && !crouch_pressed && (!crouch_held || pressed & btn::SPRINT != 0 || p.running != 0);
    // Senza fiato si riparte solo dopo averne recuperato un po': niente scatti a singhiozzo.
    p.running = (wants_sprint && p.stamina > if p.running != 0 { 0.0 } else { 0.15 }) as u32;
    let running = p.running != 0;
    if p.slide_t > 0.0 {
        p.slide_t = (p.slide_t - DT).max(0.0);
        if p.air != 0 || p.helping != 0 {
            p.slide_t = 0.0;
        }
    } else {
        p.stamina = (p.stamina + if running { -DT / c.sprint_secs } else { DT / c.rest_secs }).clamp(0.0, 1.0);
    }
    p.run_out = if running { c.run_out } else { (p.run_out - DT).max(0.0) };

    let sliding = p.slide_t > 0.0;
    let wants_crouch = p.air == 0 && p.helping == 0 && !running && (sliding || crouch_held);
    let crouch_rate = DT / (c.crouch_secs.max(0.04) * if sliding { 0.45 } else { 1.0 });
    p.crouch = (p.crouch + if wants_crouch { crouch_rate } else { -crouch_rate }).clamp(0.0, 1.0);

    let (s, k) = (p.yaw as f32 * (TAU / 65536.0)).sin_cos();
    let slide_expected = if sliding {
        let frac = (p.slide_t / c.slide_secs.max(0.05)).clamp(0.0, 1.0);
        let base_crouch = c.walk * c.crouch_speed;
        let cur_spd = (base_crouch + (c.slide_speed - base_crouch) * frac.powf(1.35)) * if p.slow > 0.0 { c.dm_trap_slow } else { 1.0 };
        // Leggera sterzata laterale durante la scivolata per aggirare gli spigoli con fluidità.
        let steer = r * 0.22;
        let dx = p.slide_x + k * steer;
        let dz = p.slide_z - s * steer;
        let dl = dx.hypot(dz).max(0.01);
        let (tx, tz) = (dx / dl * cur_spd, dz / dl * cur_spd);
        let blend = (c.accel * 1.4 * DT).min(1.0);
        p.vx += (tx - p.vx) * blend;
        p.vz += (tz - p.vz) * blend;
        cur_spd
    } else {
        let sl = p.slot as usize;
        let wid = p.weapon[sl];
        let wc = w.weapon_cfg(wid, p.upgraded[sl]);
        let sawing = wid != 0
            && wc.heavy > 0.0
            && b & btn::FIRE != 0
            && p.mag[sl] > 0
            && p.reload == 0.0
            && p.swap == 0.0
            && p.run_out == 0.0
            && p.overheated == 0.0
            && p.cook == 0.0
            && p.helping == 0
            && p.throw_t == 0.0
            && p.melee <= c.melee_secs * 0.35;
        let aim_mult = 1.0 - (1.0 - c.aim_speed) * p.aim;
        let crouch_mult = 1.0 - (1.0 - c.crouch_speed) * p.crouch;
        let stance_mult = aim_mult.min(crouch_mult) * (1.0 - 0.10 * p.aim * p.crouch);
        let mut speed = if running { c.sprint } else { c.walk * if sawing { stance_mult.min(wc.heavy) } else { stance_mult } };
        if p.slow > 0.0 {
            speed *= c.dm_trap_slow;
        }
        // Angolo 0 guarda verso -Z, come la camera di Three.js.
        let (tx, tz) = ((-s * f + k * r) * speed, (-k * f - s * r) * speed);
        // In aria si corregge appena la traiettoria: lo slancio è quello dello stacco.
        let blend = (c.accel * if p.air != 0 { c.air_control } else { 1.0 } * DT).min(1.0);
        p.vx += (tx - p.vx) * blend;
        p.vz += (tz - p.vz) * blend;
        0.0
    };

    let (mut x, mut z) = (p.x + p.vx * DT, p.z + p.vz * DT);
    // I Brinati fanno massa: ci si passa a fatica, non attraverso.
    if !mode::is_dm(w.m.mode) {
        for e in 0..MAX_ENEMIES {
            if w.view.state[e] < st::CHASE {
                continue;
            }
            let (dx, dz) = (x - w.view.x[e], z - w.view.z[e]);
            if (w.view.y[e] - p.y).abs() > site::SAME {
                continue;
            }
            let d2 = dx * dx + dz * dz;
            const GAP: f32 = 0.6;
            if d2 < GAP * GAP && d2 > 1e-6 {
                let d = d2.sqrt();
                let push = (GAP - d) * 0.5 / d;
                x += dx * push;
                z += dz * push;
            }
        }
    }
    // Gli ostacoli valgono dal pavimento in su anche per chi è in aria: su scrivanie e ringhiere non si sale.
    let low = site::ground(&w.map, x, z, p.floor).min(p.y);
    collide(&w.map, &mut x, &mut z, low, p.y, c.radius, true);
    if p.air != 0 {
        site::keep_off_slab(&w.map, p, &mut x, &mut z);
    }
    // La velocità segue lo spostamento reale, così si scivola lungo i muri.
    p.vx = (x - p.x) / DT;
    p.vz = (z - p.z) / DT;
    p.x = x;
    p.z = z;
    // Se durante la scivolata si impatta frontalmente un ostacolo, la scivolata termina subito.
    if sliding && p.vx.hypot(p.vz) < slide_expected * 0.35 {
        p.slide_t = 0.0;
    }
}

fn act(w: &mut World, i: usize, p: &mut Player, b: u32, pressed: u32) {
    for t in [&mut p.cooldown, &mut p.swap, &mut p.melee, &mut p.queued, &mut p.throw_t] {
        *t = (*t - DT).max(0.0);
    }
    p.bloom *= 1.0 - 8.0 * DT;

    let s = p.slot as usize;
    let wid = p.weapon[s];
    let wc = w.weapon_cfg(wid, p.upgraded[s]);
    let up = p.alive == life::UP;
    // Granata: tieni premuto G per cuocere la miccia, rilascia per lanciare.
    if up && p.cook == 0.0 && p.throw_t == 0.0 && pressed & btn::GRENADE != 0 && p.grenades > 0 && p.helping == 0 {
        p.cook = w.cfg.grenade_fuse;
        p.reload = 0.0;
        p.burst = 0;
        p.queued = 0.0;
    }
    if up && p.cook > 0.0 {
        step_heat(w, i, p, false);
        p.aim = (p.aim - DT / w.cfg.aim_secs).max(0.0);
        p.cook -= DT;
        if p.cook <= 0.0 {
            p.cook = 0.0;
            p.grenades = p.grenades.saturating_sub(1);
            p.throw_t = w.cfg.grenade_throw;
            if w.m.authority != 0 {
                w.players[i] = *p;
                grenade::detonate(w, i, p.x, p.y + 1.2, p.z);
                *p = w.players[i];
            }
        } else if b & btn::GRENADE == 0 {
            let rem = p.cook;
            p.cook = 0.0;
            p.grenades = p.grenades.saturating_sub(1);
            p.throw_t = w.cfg.grenade_throw;
            if w.m.authority != 0 {
                let (f, ..) = facing(p);
                let o = [p.x, eye(p) - 0.08, p.z];
                let ahead = (ray::map(&w.map, o, f, 0.42) - 0.1).max(0.0);
                let spd = w.cfg.grenade_speed;
                grenade::spawn(
                    w, i,
                    o[0] + f[0] * ahead, o[1] + f[1] * ahead, o[2] + f[2] * ahead,
                    f[0] * spd + p.vx * 0.25, f[1] * spd + 2.4, f[2] * spd + p.vz * 0.25,
                    rem,
                );
                w.event(ev::THROW, i as u32, 0, o[0], o[1], o[2]);
            }
        }
        return;
    }
    // Rialzare viene prima di tutto: mani occupate, niente spari né ricarica (solo in Brinati).
    let who = if !mode::is_dm(w.m.mode) && up && b & btn::USE != 0 && p.cook == 0.0 {
        fallen_near(w, i, p).map_or(0, |k| k as u32 + 1)
    } else {
        0
    };
    if who != p.helping {
        p.helping = who;
        p.fix = 0.0;
    }
    if who != 0 {
        step_heat(w, i, p, false);
        p.reload = 0.0;
        aid(w, i, p, who as usize - 1);
        p.aim = (p.aim - DT / w.cfg.aim_secs).max(0.0);
        return;
    }
    if p.reload > 0.0 {
        p.reload -= DT;
        if p.reload <= 0.0 {
            p.reload = 0.0;
            let take = (wc.mag as u32 - p.mag[s]).min(p.reserve[s]);
            p.mag[s] += take;
            // Nel Gioco delle armi non si compra niente: la riserva non finisce.
            if w.m.mode != mode::GUN_GAME {
                p.reserve[s] -= take;
            }
        }
    }
    // Il sole accumulato torna da solo, ma solo dove c'è corrente.
    if wid != 0 && wc.solar > 0.0 && p.mag[s] < wc.mag as u32 && site::zone_at(&w.map, p.x, p.z, p.floor).is_some_and(|z| w.site.lit >> z & 1 != 0) {
        p.charge += wc.solar * DT;
        if p.charge >= 1.0 {
            p.charge -= 1.0;
            p.mag[s] += 1;
        }
    }
    if pressed & btn::SWAP != 0 && p.weapon[1 - s] != 0 && p.swap <= 0.0 && p.throw_t <= 0.15 {
        step_heat(w, i, p, false);
        p.burst = 0;
        p.slot = 1 - p.slot;
        p.swap = SWAP_SECS;
        p.reload = 0.0;
        p.queued = 0.0;
        return;
    }

    let wants_aim = wid != 0 && b & btn::AIM != 0 && p.reload == 0.0 && p.swap == 0.0 && p.melee == 0.0 && p.running == 0 && p.throw_t <= 0.15;
    p.aim = (p.aim + if wants_aim { DT } else { -DT } / w.cfg.aim_secs).clamp(0.0, 1.0);

    // Arrivati alla torcia nel Gioco delle armi non c'è altro in mano: colpisce anche il grilletto.
    let swing = if wid == 0 && w.m.mode == mode::GUN_GAME { btn::MELEE | btn::FIRE } else { btn::MELEE };
    if up && pressed & swing != 0 && p.melee == 0.0 && p.swap == 0.0 && p.throw_t <= 0.15 {
        p.melee = w.cfg.melee_secs;
        p.reload = 0.0;
        melee(w, i, p);
    }
    if pressed & btn::FIRE != 0 {
        p.queued = CLICK_MEMORY;
    }
    let sawing = wid != 0
        && wc.overheat > 0.0
        && b & btn::FIRE != 0
        && p.mag[s] > 0
        && p.reload == 0.0
        && p.swap == 0.0
        && p.run_out == 0.0
        && p.melee <= w.cfg.melee_secs * 0.35
        && p.throw_t == 0.0
        && p.overheated == 0.0;
    step_heat(w, i, p, sawing);
    let overheated = wid != 0 && wc.overheat > 0.0 && p.overheated > 0.0;
    let busy = p.reload > 0.0 || p.swap > 0.0 || p.run_out > 0.0 || p.melee > w.cfg.melee_secs * 0.35 || p.cooldown > 0.0 || p.throw_t > 0.0 || overheated;
    let trigger = p.burst > 0 || if wc.auto != 0.0 { b & btn::FIRE != 0 } else { p.queued > 0.0 };
    if wid != 0 && trigger && !busy && p.mag[s] > 0 {
        p.queued = 0.0;
        fire(w, i, p, &wc);
    }
    if p.mag[s] == 0 {
        p.burst = 0;
    }
    let empty = p.mag[s] == 0 && p.cooldown == 0.0;
    if wid != 0 && (pressed & btn::RELOAD != 0 || empty) && p.reload == 0.0 && p.swap == 0.0 && p.throw_t <= 0.15 && p.mag[s] < wc.mag as u32 && p.reserve[s] > 0 {
        p.reload = wc.reload * if site::has(p, site::badge::OVERTIME) { w.cfg.reload_fast } else { 1.0 };
        p.burst = 0;
    }

    if !up {
        return;
    }
    if pressed & btn::USE != 0 {
        site::activate(w, i, p);
    }
    if !mode::is_dm(w.m.mode) {
        fix(w, i, p, b & btn::USE != 0);
    }
}

fn step_heat(w: &mut World, i: usize, p: &mut Player, sawing: bool) {
    let hw = (0..2)
        .filter(|&k| p.weapon[k] != 0)
        .map(|k| w.weapon_cfg(p.weapon[k], p.upgraded[k]))
        .find(|wc| wc.overheat > 0.0);
    let Some(hw) = hw else {
        p.heat = 0.0;
        p.overheated = 0.0;
        return;
    };
    let lock = hw.cool_lock.max(0.1);
    if p.overheated > 0.0 {
        p.overheated = (p.overheated - DT).max(0.0);
        p.heat = (p.overheated / lock).clamp(0.0, 1.0);
    } else if sawing {
        p.heat = (p.heat + DT / hw.overheat).min(1.0);
        if p.heat >= 1.0 {
            p.overheated = lock;
            w.event(ev::OVERHEAT, i as u32, p.weapon[p.slot as usize], p.x, eye(p), p.z);
        }
    } else if p.heat > 0.0 {
        p.heat = (p.heat - DT / (lock * 0.75)).max(0.0);
    }
}

fn eye(p: &Player) -> f32 {
    if p.alive == life::DOWN {
        return p.y + EYE_DOWN;
    }
    let slide_dip = if p.slide_t > 0.0 { (EYE_CROUCH - EYE_SLIDE) * (p.slide_t / 0.22).min(1.0) } else { 0.0 };
    p.y + EYE - (EYE - EYE_CROUCH) * p.crouch - slide_dip
}

/// Il compagno a terra più vicino, se è a portata di mano. Il client conosce la sua posizione dagli snapshot.
fn fallen_near(w: &World, me: usize, p: &Player) -> Option<usize> {
    let mut best = (USE_RANGE, None);
    for (k, q) in w.players.iter().enumerate() {
        let d = (q.x - p.x).hypot(q.z - p.z);
        if k != me && (q.y - p.y).abs() < site::SAME && q.alive == life::DOWN && d < best.0 {
            best = (d, Some(k));
        }
    }
    best.1
}

fn aid(w: &mut World, i: usize, p: &mut Player, who: usize) {
    p.fix += DT / if site::has(p, site::badge::SAFETY) { w.cfg.aid_fast } else { 1.0 };
    if w.m.authority == 0 {
        return;
    }
    let done = p.fix / w.cfg.aid_secs;
    let q = &mut w.players[who];
    q.help = q.help.max(done.min(1.0));
    q.help_t = AID_MEMORY;
    if done < 1.0 {
        return;
    }
    p.fix = 0.0;
    p.helping = 0;
    p.kwh += w.cfg.k_aid as u32 * site::mult(w);
    w.stats[i].aids += 1;
    enemy::rise(w, who, i as u32);
}

fn facing(p: &Player) -> ([f32; 3], [f32; 3], [f32; 3]) {
    let (sy, cy) = (p.yaw as f32 * (TAU / 65536.0)).sin_cos();
    let (sp, cp) = (p.pitch as f32 * (TAU / 65536.0)).sin_cos();
    ([-sy * cp, sp, -cy * cp], [cy, 0.0, -sy], [sy * sp, cp, cy * sp])
}

/// Numero tra 0 e 1 che dipende solo dal colpo: client e server vedono la stessa rosata.
fn scatter(player: usize, shot: u32, k: u32) -> f32 {
    let mut h = shot.wrapping_mul(0x9E37_79B1) ^ (player as u32).wrapping_mul(0x85EB_CA77) ^ k.wrapping_mul(0xC2B2_AE3D);
    h = (h ^ (h >> 15)).wrapping_mul(0x2C1B_3C6D);
    h = (h ^ (h >> 12)).wrapping_mul(0x297A_2D39);
    ((h ^ (h >> 15)) >> 8) as f32 / 16_777_216.0
}

fn fire(w: &mut World, i: usize, p: &mut Player, wc: &Weapon) {
    p.mag[p.slot as usize] -= 1;
    p.burst = if p.burst > 0 { p.burst - 1 } else { (wc.burst as u32).saturating_sub(1) };
    p.cooldown = if p.burst > 0 { wc.burst_gap } else { wc.gap };
    p.shots += 1;
    let (f, r, u) = facing(p);
    let o = [p.x, eye(p), p.z];
    let moving = (p.vx.hypot(p.vz) / w.cfg.walk).min(1.0);
    let base = wc.spread + (wc.spread_aim - wc.spread) * p.aim;
    let crouch_acc = 1.0 - (1.0 - w.cfg.crouch_spread) * p.crouch;
    let spread = base * crouch_acc * (1.0 + p.bloom + 0.4 * moving * (1.0 - p.aim) * (1.0 - 0.45 * p.crouch));
    p.bloom += wc.bloom * crouch_acc;

    // Lanciarazzi fotovoltaico: proiettile fisico dritto senza gravità.
    if wc.rocket > 0.0 {
        if w.m.authority != 0 {
            let ahead = (ray::map(&w.map, o, f, 0.55) - 0.14).max(0.0);
            let spd = wc.rocket;
            let (r_rad, r_dmg) = if mode::is_dm(w.m.mode) {
                (wc.splash.min(4.2).max(2.5), wc.pvp_damage)
            } else {
                (wc.splash.max(2.5), wc.damage)
            };
            grenade::spawn_rocket(
                w, i,
                o[0] + f[0] * ahead, o[1] + f[1] * ahead - 0.04, o[2] + f[2] * ahead,
                f[0] * spd, f[1] * spd, f[2] * spd,
                r_rad, r_dmg,
            );
            w.stats[i].shots += 1;
            let s = p.slot as usize;
            w.event(ev::SHOT, i as u32, p.weapon[s] | (p.upgraded[s] << 7), p.x, eye(p), p.z);
        }
        return;
    }

    if mode::is_dm(w.m.mode) {
        fire_pvp(w, i, p, wc, o, f, r, u, spread);
        return;
    }

    let mut damage = [0.0f32; MAX_ENEMIES];
    let mut heads = 0u64;
    let mut first_hit: Option<(usize, f32, f32, f32)> = None;
    let mut splash_pos: Option<[f32; 3]> = None;
    if wc.cone > 0.0 {
        let melee_arc = wc.range <= 4.0;
        let (sy, cy) = (p.yaw as f32 * (TAU / 65536.0)).sin_cos();
        let fh = [-sy, -cy];
        for e in 0..MAX_ENEMIES {
            if w.view.state[e] == st::FREE {
                continue;
            }
            let v = [w.view.x[e] - o[0], w.view.y[e] + 1.1 - o[1], w.view.z[e] - o[2]];
            let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(0.1);
            let d = v.map(|a| a / l);
            let in_arc = if melee_arc {
                let dh = v[0].hypot(v[2]);
                (w.view.y[e] - p.y).abs() < site::SAME
                    && dh < wc.range
                    && (dh < 0.75 || (v[0] * fh[0] + v[2] * fh[1]) > dh * wc.cone.cos())
                    && ray::map(&w.map, o, d, (l - 0.25).max(0.05)) >= (l - 0.25).max(0.05)
            } else {
                l < wc.range && (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) > wc.cone.cos() && ray::map(&w.map, o, d, l) >= l
            };
            if in_arc {
                damage[e] = wc.damage;
                if (w.shot_n as usize) < MAX_SHOTS {
                    w.shots[w.shot_n as usize] = Shot { x: w.view.x[e], y: w.view.y[e] + 1.1, z: w.view.z[e], kind: 2, enemy: e as u32 };
                    w.shot_n += 1;
                }
            }
        }
        if melee_arc && w.shot_n == 0 {
            let wall = ray::map(&w.map, o, f, 1.55);
            if wall < 1.55 {
                mark(w, o, f, wall, 1, 0);
            }
        }
    }
    for k in 0..if wc.cone > 0.0 { 0 } else { u32::MAX }.min(wc.pellets as u32).min(MAX_SHOTS as u32) {
        let radius = spread * scatter(i, p.shots, k * 2).sqrt();
        let (sa, ca) = (scatter(i, p.shots, k * 2 + 1) * TAU).sin_cos();
        let mut d = [0.0f32; 3];
        for a in 0..3 {
            d[a] = f[a] + r[a] * ca * radius + u[a] * sa * radius;
        }
        let l = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        d = d.map(|v| v / l);

        let wall = ray::map(&w.map, o, d, wc.range);
        // Dal più vicino al più lontano: chi perfora continua, gli altri si fermano al primo.
        let (mut hit_e, mut through, mut open) = (0u64, wc.damage, true);
        for _ in 0..(wc.pierce as u32).max(1) {
            let mut next = (wall, 0, 0);
            for e in 0..MAX_ENEMIES {
                if hit_e >> e & 1 == 0
                    && let Some((te, head)) = ray::enemy(&w.view, e, o, d)
                    && te < next.0
                {
                    next = (te, 2 + head as u32, e);
                }
            }
            let (t, kind, who) = next;
            if kind == 0 {
                break;
            }
            hit_e |= 1u64 << who;
            open = wc.pierce > 1.0;
            damage[who] += through * if kind == 3 { wc.head } else { 1.0 };
            heads |= ((kind == 3) as u64) << who;
            if first_hit.is_none() {
                first_hit = Some((who, o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t));
            }
            if splash_pos.is_none() {
                splash_pos = Some([o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]);
            }
            through *= 0.85;
            mark(w, o, d, t, kind, who);
        }
        if open {
            mark(w, o, d, wall, (wall < wc.range) as u32, 0);
            if splash_pos.is_none() {
                splash_pos = Some([o[0] + d[0] * wall, o[1] + d[1] * wall, o[2] + d[2] * wall]);
            }
        }
    }

    // Arco voltaico / armi con catena: rimbalza fino a `chain` nemici vicini entro `chain_range` (default 4,5 m).
    if wc.chain > 0.0
        && let Some((start_e, sx, sy, sz)) = first_hit
    {
        let mut last = (start_e, sx, sy, sz);
        let mut hit_mask = 1u64 << start_e;
        let chain_dmg = wc.damage * 0.65;
        let chain_r = if wc.chain_range > 0.0 { wc.chain_range } else { 4.5 };
        for _ in 0..(wc.chain as usize).min(MAX_ENEMIES) {
            let mut best = (chain_r, None);
            for e in 0..MAX_ENEMIES {
                if hit_mask >> e & 1 != 0 || w.view.state[e] == st::FREE {
                    continue;
                }
                let (ex, ey, ez) = (w.view.x[e], w.view.y[e] + 1.1, w.view.z[e]);
                if (ey - last.2).abs() > 2.0 {
                    continue;
                }
                let dist = (ex - last.1).hypot(ez - last.3);
                if dist < best.0 {
                    best = (dist, Some((e, ex, ey, ez)));
                }
            }
            let Some((ne, nx, ny, nz)) = best.1 else { break };
            hit_mask |= 1u64 << ne;
            damage[ne] += chain_dmg;
            if (w.shot_n as usize) < MAX_SHOTS {
                w.shots[w.shot_n as usize] = Shot { x: nx, y: ny, z: nz, kind: 2, enemy: ne as u32 };
                w.shot_n += 1;
            }
            last = (ne, nx, ny, nz);
        }
    }

    // Pistola a raggi gamma: esplosione radiale plasma al punto d'impatto.
    if wc.splash > 0.0 && wc.rocket == 0.0
        && let Some(sp) = splash_pos
    {
        let r = wc.splash.max(0.2);
        for e in 0..MAX_ENEMIES {
            if w.view.state[e] == st::FREE || damage[e] > 0.0 {
                continue;
            }
            let (ex, ey, ez) = (w.view.x[e], w.view.y[e] + 1.0, w.view.z[e]);
            let (dx, dy, dz) = (ex - sp[0], ey - sp[1], ez - sp[2]);
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            if dist <= r {
                let d_vec = [dx / dist.max(0.05), dy / dist.max(0.05), dz / dist.max(0.05)];
                if dist < 0.6 || ray::map(&w.map, sp, d_vec, dist) >= dist - 0.15 {
                    let falloff = 1.0 - (dist / r) * 0.7;
                    damage[e] += wc.damage * 0.65 * falloff;
                }
            }
        }
    }

    if w.m.authority == 0 {
        return;
    }
    w.stats[i].shots += 1;
    let s = p.slot as usize;
    w.event(ev::SHOT, i as u32, p.weapon[s] | (p.upgraded[s] << 7), p.x, eye(p), p.z);
    let mut any = false;
    for (e, dmg) in damage.into_iter().enumerate() {
        if dmg > 0.0 {
            let resist = if w.en.kind[e] == kind::ZAMPOGNARO { 0.45 } else { 1.0 };
            any |= hurt_enemy(w, i, p, e, dmg, heads >> e & 1 != 0, wc.knock * resist);
            w.en.stagger[e] = w.en.stagger[e].max(wc.pin * resist);
            w.en.slow[e] = w.en.slow[e].max(wc.slow);
        }
    }
    w.stats[i].hits += any as u32;
}

#[allow(clippy::too_many_arguments)]
fn fire_pvp(w: &mut World, i: usize, p: &mut Player, wc: &Weapon, o: [f32; 3], f: [f32; 3], r: [f32; 3], u: [f32; 3], spread: f32) {
    let mut damage = [0.0f32; MAX_PLAYERS];
    let mut heads = 0u32;
    let mut first_hit: Option<(usize, f32, f32, f32)> = None;
    let mut splash_pos: Option<[f32; 3]> = None;

    if wc.cone > 0.0 {
        let melee_arc = wc.range <= 4.0;
        let (sy, cy) = (p.yaw as f32 * (TAU / 65536.0)).sin_cos();
        let fh = [-sy, -cy];
        for k in 0..MAX_PLAYERS {
            if is_ally(w, i, k) || w.pview.alive[k] != life::UP {
                continue;
            }
            let mid_y = 1.1 - 0.35 * w.pview.crouch[k];
            let v = [w.pview.x[k] - o[0], w.pview.y[k] + mid_y - o[1], w.pview.z[k] - o[2]];
            let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(0.1);
            let d = v.map(|a| a / l);
            let in_arc = if melee_arc {
                let dh = v[0].hypot(v[2]);
                (w.pview.y[k] - p.y).abs() < site::SAME
                    && dh < wc.range
                    && (dh < 0.75 || (v[0] * fh[0] + v[2] * fh[1]) > dh * wc.cone.cos())
                    && ray::map(&w.map, o, d, (l - 0.25).max(0.05)) >= (l - 0.25).max(0.05)
            } else {
                l < wc.range && (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) > wc.cone.cos() && ray::map(&w.map, o, d, l) >= l
            };
            if in_arc {
                damage[k] = wc.pvp_damage;
                if (w.shot_n as usize) < MAX_SHOTS {
                    w.shots[w.shot_n as usize] = Shot { x: w.pview.x[k], y: w.pview.y[k] + mid_y, z: w.pview.z[k], kind: 2, enemy: k as u32 };
                    w.shot_n += 1;
                }
            }
        }
    }

    for k in 0..if wc.cone > 0.0 { 0 } else { u32::MAX }.min(wc.pellets as u32).min(MAX_SHOTS as u32) {
        let radius = spread * scatter(i, p.shots, k * 2).sqrt();
        let (sa, ca) = (scatter(i, p.shots, k * 2 + 1) * TAU).sin_cos();
        let mut d = [0.0f32; 3];
        for a in 0..3 {
            d[a] = f[a] + r[a] * ca * radius + u[a] * sa * radius;
        }
        let l = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        d = d.map(|v| v / l);

        let wall = ray::map(&w.map, o, d, wc.range);
        let (mut hit_p, mut through, mut open) = (0u32, wc.pvp_damage, true);
        for _ in 0..(wc.pierce as u32).max(1) {
            let mut next = (wall, 0, 0);
            for target in 0..MAX_PLAYERS {
                if !is_ally(w, i, target)
                    && hit_p >> target & 1 == 0
                    && let Some((tp, head)) = ray::player(&w.pview, target, o, d)
                    && tp < next.0
                {
                    next = (tp, 2 + head as u32, target);
                }
            }
            let (t, kind, who) = next;
            if kind == 0 {
                break;
            }
            hit_p |= 1 << who;
            open = wc.pierce > 1.0;
            let dist_scale = if wc.pellets > 1.0 { 1.0 - ((t - 7.0) / 15.0).clamp(0.0, 0.7) } else { 1.0 };
            damage[who] += through * dist_scale * if kind == 3 { wc.pvp_head } else { 1.0 };
            heads |= ((kind == 3) as u32) << who;
            if first_hit.is_none() {
                first_hit = Some((who, o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t));
            }
            if splash_pos.is_none() {
                splash_pos = Some([o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]);
            }
            through *= 0.85;
            mark(w, o, d, t, kind, who);
        }
        if open {
            mark(w, o, d, wall, (wall < wc.range) as u32, 0);
            if splash_pos.is_none() {
                splash_pos = Some([o[0] + d[0] * wall, o[1] + d[1] * wall, o[2] + d[2] * wall]);
            }
        }
    }

    if wc.chain > 0.0
        && let Some((start_p, sx, sy, sz)) = first_hit
    {
        let mut last = (start_p, sx, sy, sz);
        let mut hit_mask = (1u32 << start_p) | (1u32 << i);
        let chain_dmg = wc.pvp_damage * 0.65;
        let chain_r = if wc.chain_range > 0.0 { wc.chain_range } else { 4.5 };
        for _ in 0..(wc.chain as usize).min(MAX_PLAYERS) {
            let mut best = (chain_r, None);
            for k in 0..MAX_PLAYERS {
                if hit_mask >> k & 1 != 0 || is_ally(w, i, k) || w.pview.alive[k] != life::UP {
                    continue;
                }
                let (px, py, pz) = (w.pview.x[k], w.pview.y[k] + 1.1 - 0.35 * w.pview.crouch[k], w.pview.z[k]);
                if (py - last.2).abs() > 2.0 {
                    continue;
                }
                let dist = (px - last.1).hypot(pz - last.3);
                if dist < best.0 {
                    best = (dist, Some((k, px, py, pz)));
                }
            }
            let Some((nk, nx, ny, nz)) = best.1 else { break };
            hit_mask |= 1 << nk;
            damage[nk] += chain_dmg;
            if (w.shot_n as usize) < MAX_SHOTS {
                w.shots[w.shot_n as usize] = Shot { x: nx, y: ny, z: nz, kind: 2, enemy: nk as u32 };
                w.shot_n += 1;
            }
            last = (nk, nx, ny, nz);
        }
    }

    if wc.splash > 0.0 && wc.rocket == 0.0
        && let Some(sp) = splash_pos
    {
        let r_sp = wc.splash.max(0.2);
        for k in 0..MAX_PLAYERS {
            if is_ally(w, i, k) || w.pview.alive[k] != life::UP || damage[k] > 0.0 {
                continue;
            }
            let (px, py, pz) = (w.pview.x[k], w.pview.y[k] + 1.0 - 0.32 * w.pview.crouch[k], w.pview.z[k]);
            let (dx, dy, dz) = (px - sp[0], py - sp[1], pz - sp[2]);
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            if dist <= r_sp {
                let d_vec = [dx / dist.max(0.05), dy / dist.max(0.05), dz / dist.max(0.05)];
                if dist < 0.6 || ray::map(&w.map, sp, d_vec, dist) >= dist - 0.15 {
                    let falloff = 1.0 - (dist / r_sp) * 0.7;
                    damage[k] += wc.pvp_damage * 0.65 * falloff;
                }
            }
        }
    }

    if w.m.authority == 0 {
        return;
    }
    let s = p.slot as usize;
    let wid = p.weapon[s];
    w.stats[i].shots += 1;
    w.event(ev::SHOT, i as u32, wid | (p.upgraded[s] << 7), p.x, eye(p), p.z);
    let slow_s = if wc.slow > 0.0 { wc.slow.min(0.8) } else if wc.pin > 0.0 { 0.5 } else { 0.0 };
    let mut any = false;
    w.players[i] = *p;
    for (k, dmg) in damage.into_iter().enumerate() {
        if dmg > 0.0 && w.players[k].alive == life::UP && w.pgen[k] == w.pview.generation[k] {
            if slow_s > 0.0 {
                w.players[k].slow = w.players[k].slow.max(slow_s);
            }
            any |= enemy::hurt_player(w, i, k, dmg, heads >> k & 1 != 0, wid, p.x, p.z);
        }
    }
    *p = w.players[i];
    w.stats[i].hits += any as u32;
}

fn mark(w: &mut World, o: [f32; 3], d: [f32; 3], t: f32, kind: u32, enemy: usize) {
    let n = w.shot_n as usize;
    if n < MAX_SHOTS {
        w.shots[n] = Shot { x: o[0] + d[0] * t, y: o[1] + d[1] * t, z: o[2] + d[2] * t, kind, enemy: enemy as u32 };
        w.shot_n += 1;
    }
}

fn melee(w: &mut World, i: usize, p: &mut Player) {
    if w.m.authority == 0 {
        return;
    }
    let (f, ..) = facing(p);
    if mode::is_dm(w.m.mode) {
        let mut best = (w.cfg.melee_range, None);
        for k in 0..MAX_PLAYERS {
            if is_ally(w, i, k) || w.pview.alive[k] != life::UP {
                continue;
            }
            let (dx, dz) = (w.pview.x[k] - p.x, w.pview.z[k] - p.z);
            let d = dx.hypot(dz);
            if (w.pview.y[k] - p.y).abs() < site::SAME && d < best.0 && (dx * f[0] + dz * f[2]) > d * 0.5 {
                best = (d, Some(k));
            }
        }
        w.event(ev::MELEE, i as u32, best.1.is_some() as u32, p.x, p.y + 1.3, p.z);
        if let Some(k) = best.1
            && w.players[k].alive == life::UP
            && w.pgen[k] == w.pview.generation[k]
        {
            w.players[i] = *p;
            enemy::hurt_player(w, i, k, w.cfg.dm_melee_dmg, false, TORCH, p.x, p.z);
            *p = w.players[i];
        }
        return;
    }
    let mut best = (w.cfg.melee_range, None);
    for e in 0..MAX_ENEMIES {
        let (dx, dz) = (w.view.x[e] - p.x, w.view.z[e] - p.z);
        let d = dx.hypot(dz);
        if w.view.state[e] != st::FREE && (w.view.y[e] - p.y).abs() < site::SAME && d < best.0 && (dx * f[0] + dz * f[2]) > d * 0.5 {
            best = (d, Some(e));
        }
    }
    w.event(ev::MELEE, i as u32, best.1.is_some() as u32, p.x, p.y + 1.3, p.z);
    if let Some(e) = best.1 {
        hurt_enemy(w, i, p, e, w.cfg.melee_dmg, false, 3.5);
    }
}

fn hurt_enemy(w: &mut World, i: usize, p: &mut Player, e: usize, dmg: f32, head: bool, knock: f32) -> bool {
    // Riavvolto si vedeva, ma intanto può essere già caduto o il posto riusato.
    if w.en.state[e] == st::FREE || w.en.generation[e] != w.view.generation[e] {
        return false;
    }
    let (dx, dz) = (w.en.x[e] - p.x, w.en.z[e] - p.z);
    let l = dx.hypot(dz).max(0.1);
    let falloff = (1.0 - l / 9.0).max(0.2);
    let resist = if w.en.kind[e] == kind::ZAMPOGNARO { 0.45 } else { 1.0 };
    w.en.vx[e] += dx / l * knock * falloff;
    w.en.vz[e] += dz / l * knock * falloff;
    if knock > 2.0 {
        w.en.stagger[e] = w.en.stagger[e].max(0.35 * falloff * resist);
    }
    let dmg = if w.site.insta_t > 0.0 { dmg.max(w.en.hp[e] + 1.0) } else { dmg };
    w.en.hp[e] -= dmg;
    let killed = w.en.hp[e] <= 0.0;
    let c = w.cfg;
    let mult = site::mult(w);
    let s = &mut w.stats[i];
    let mut gain = c.k_hit as u32 * mult;
    s.k_hits += gain;
    if killed {
        let k = if head { c.k_head } else { c.k_kill } as u32 * mult;
        gain += k;
        s.kills += 1;
        if head {
            s.heads += 1;
            s.k_heads += k;
        } else {
            s.k_kills += k;
        }
    }
    p.kwh += gain;
    let (x, y, z) = (w.en.x[e], w.en.y[e], w.en.z[e]);
    let (was_state, floor) = (w.en.state[e], w.en.floor[e]);
    w.event(ev::HIT, i as u32, head as u32 | (killed as u32) << 1 | gain << 8 | (e as u32) << 24, x, y + if head { ray::HEAD_Y } else { 1.1 }, z);
    if killed {
        w.en.state[e] = st::FREE;
        site::maybe_drop(w, x, y, z, floor, was_state);
    }
    true
}

/// Ingresso da riparare alla portata di chi sta in (x, z). Lungo il portone largo vale l'intera soglia.
pub fn broken_near(w: &World, p: &Player) -> Option<usize> {
    (0..w.map.n_open as usize).find(|o| {
        let g = &w.map.open[*o];
        if g.active == 0 || g.sky != 0 || p.floor != 0 || w.panels[*o] >= PANELS {
            return false;
        }
        let span = (g.half - 0.35).max(0.0);
        let along = ((p.x - g.x) * g.nz - (p.z - g.z) * g.nx).clamp(-span, span);
        let (cx, cz) = (g.x + g.nx * 0.5 + g.nz * along, g.z + g.nz * 0.5 - g.nx * along);
        (cx - p.x).hypot(cz - p.z) < USE_RANGE
    })
}

fn fix(w: &mut World, i: usize, p: &mut Player, holding: bool) {
    let target = if holding && p.reload == 0.0 { broken_near(w, p) } else { None };
    let Some(o) = target else {
        p.fix = 0.0;
        return;
    };
    p.fix += DT;
    if p.fix < w.cfg.fix_secs {
        return;
    }
    p.fix = 0.0;
    if w.m.authority == 0 {
        return;
    }
    w.panels[o] += 1;
    w.stats[i].panels += 1;
    let mult = site::mult(w);
    let pay = (w.cfg.k_panel as u32 * mult).min((w.cfg.k_panel_max as u32 * mult).saturating_sub(p.fixed));
    p.fixed += pay;
    p.kwh += pay;
    w.stats[i].k_panels += pay;
    let g = w.map.open[o];
    w.event(ev::FIXED, o as u32, i as u32, g.x, 1.4, g.z);
}

/// Riporta la vista di nemici (e giocatori in Deathmatch) all'istante mostrato a chi comanda.
fn rewind(w: &mut World, view: u32, most: u32) {
    let now = w.m.tick;
    let view = view.clamp(now.saturating_sub(most) * 16, now * 16);
    // Il client interpola tra snapshot, che escono nei tick pari: qui si fa lo stesso.
    let a = (view >> 4) & !1;
    let b = if a + 2 > now { a } else { a + 2 };
    let f = if b > a { (view - a * 16) as f32 / 32.0 } else { 0.0 };
    if mode::is_dm(w.m.mode) {
        let (ha, hb) = (w.phist[a as usize % HISTORY], &w.phist[b as usize % HISTORY]);
        w.pview = ha;
        if b == a {
            return;
        }
        for k in 0..MAX_PLAYERS {
            if ha.alive[k] != life::UP && hb.alive[k] == life::UP {
                w.pview.x[k] = hb.x[k];
                w.pview.y[k] = hb.y[k];
                w.pview.z[k] = hb.z[k];
                w.pview.yaw[k] = hb.yaw[k];
                w.pview.alive[k] = hb.alive[k];
                w.pview.generation[k] = hb.generation[k];
                w.pview.crouch[k] = hb.crouch[k];
            } else if ha.alive[k] == life::UP && hb.alive[k] == life::UP && ha.generation[k] == hb.generation[k] {
                w.pview.x[k] += (hb.x[k] - ha.x[k]) * f;
                w.pview.y[k] += (hb.y[k] - ha.y[k]) * f;
                w.pview.z[k] += (hb.z[k] - ha.z[k]) * f;
                let dy = hb.yaw[k] - ha.yaw[k];
                w.pview.yaw[k] = ha.yaw[k] + (dy - (dy / TAU).round() * TAU) * f;
                w.pview.crouch[k] = ha.crouch[k] + (hb.crouch[k] - ha.crouch[k]) * f;
            }
        }
        return;
    }
    let (ha, hb) = (w.hist[a as usize % HISTORY], &w.hist[b as usize % HISTORY]);
    w.view = ha;
    if b == a {
        return;
    }
    for e in 0..MAX_ENEMIES {
        if ha.state[e] == st::FREE && hb.state[e] != st::FREE {
            w.view.x[e] = hb.x[e];
            w.view.y[e] = hb.y[e];
            w.view.z[e] = hb.z[e];
            w.view.yaw[e] = hb.yaw[e];
            w.view.hp[e] = hb.hp[e];
            w.view.state[e] = hb.state[e];
            w.view.generation[e] = hb.generation[e];
            w.view.kind[e] = hb.kind[e];
            w.view.buff[e] = hb.buff[e];
        } else if ha.state[e] != st::FREE && hb.state[e] != st::FREE && ha.generation[e] == hb.generation[e] {
            w.view.x[e] += (hb.x[e] - ha.x[e]) * f;
            w.view.y[e] += (hb.y[e] - ha.y[e]) * f;
            w.view.z[e] += (hb.z[e] - ha.z[e]) * f;
            let dy = hb.yaw[e] - ha.yaw[e];
            w.view.yaw[e] = ha.yaw[e] + (dy - (dy / TAU).round() * TAU) * f;
        }
    }
}

/// Spinge un cerchio fuori dai volumi che toccano un corpo con i piedi tra `low` e `y`. Due passate: la seconda sistema gli angoli.
pub fn collide(m: &Map, x: &mut f32, z: &mut f32, low: f32, y: f32, r: f32, player: bool) {
    for _ in 0..2 {
        for b in &m.boxes[..m.n_move as usize] {
            if b.flags & MOVE == 0 || b.y1 > y + 1.5 || b.y2 < low + 0.3 || (!player && b.flags & PLAYER_ONLY != 0) {
                continue;
            }
            let (nx, nz) = (x.clamp(b.x1, b.x2), z.clamp(b.z1, b.z2));
            let (dx, dz) = (*x - nx, *z - nz);
            let d2 = dx * dx + dz * dz;
            if d2 >= r * r {
                continue;
            }
            if d2 > 1e-10 {
                let d = d2.sqrt();
                *x = nx + dx / d * r;
                *z = nz + dz / d * r;
                continue;
            }
            // Centro dentro il volume: esce dal lato più vicino.
            let sides = [*x - b.x1, b.x2 - *x, *z - b.z1, b.z2 - *z];
            let min = sides.iter().copied().fold(f32::MAX, f32::min);
            if min == sides[0] {
                *x = b.x1 - r;
            } else if min == sides[1] {
                *x = b.x2 + r;
            } else if min == sides[2] {
                *z = b.z1 - r;
            } else {
                *z = b.z2 + r;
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
        w
    }

    fn put_enemy(w: &mut World, e: usize, x: f32, z: f32, hp: f32) {
        w.en.state[e] = st::CHASE;
        w.en.x[e] = x;
        w.en.z[e] = z;
        w.en.hp[e] = hp;
        w.en.max[e] = hp;
        enemy::remember(w);
    }

    #[test]
    fn sprint_is_faster_and_runs_out() {
        let mut w = ready();
        w.cmd[0].buttons = btn::FWD | btn::SPRINT;
        for _ in 0..20 {
            step(&mut w, 0);
        }
        assert!(w.players[0].vz < -5.5, "vz = {}", w.players[0].vz);
        for _ in 0..230 {
            step(&mut w, 0);
        }
        assert_eq!(w.players[0].running, 0);
    }

    #[test]
    fn a_headshot_kills_and_pays_more() {
        let mut w = ready();
        put_enemy(&mut w, 3, 15.0, 13.0, 90.0);
        let before = w.players[0].kwh;
        w.cmd[0].buttons = btn::FIRE;
        w.cmd[0].pitch = -((1.65f32 - 1.6).atan2(3.87) / TAU * 65536.0) as i32;
        step(&mut w, 0);
        assert_eq!(w.shots[0].kind, 3);
        assert_eq!(w.en.state[3], st::FREE);
        assert_eq!(w.players[0].kwh - before, 98);
        assert_eq!(w.players[0].mag[0], 9);
    }

    #[test]
    fn hitboxes_work_point_blank_climbing_horizontal_and_by_kind() {
        // Point-blank hit (0.15 m away, distance t == 0.0)
        let mut w = ready();
        (w.players[0].x, w.players[0].z) = (15.0, 15.0);
        put_enemy(&mut w, 0, 15.0, 14.85, 200.0);
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: 0, view: 0 };
        step(&mut w, 0);
        assert!(w.shots[0].kind >= 2, "point-blank must hit, got {}", w.shots[0].kind);

        // Horizontal shot (pitch == 0, d[1] == 0)
        let mut w = ready();
        (w.players[0].x, w.players[0].z) = (15.0, 15.0);
        put_enemy(&mut w, 1, 15.0, 12.0, 200.0);
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: 0, view: 0 };
        step(&mut w, 0);
        assert!(w.shots[0].kind >= 2, "horizontal shot must hit, got {}", w.shots[0].kind);

        // Climbing enemy elevated above sill
        let mut w = ready();
        (w.players[0].x, w.players[0].z) = (15.0, 15.0);
        put_enemy(&mut w, 2, 15.0, 12.0, 200.0);
        w.en.state[2] = st::CLIMB;
        w.en.y[2] = 0.0;
        enemy::remember(&mut w);
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: 0, view: 0 };
        step(&mut w, 0);
        assert!(w.shots[0].kind >= 2, "climbing enemy at eye height must hit, got {}", w.shots[0].kind);

        // Folata side headshot (head leaned forward along yaw)
        let mut w = ready();
        (w.players[0].x, w.players[0].z) = (15.0, 15.0);
        put_enemy(&mut w, 3, 15.0, 12.0, 200.0);
        w.en.kind[3] = kind::FOLATA;
        w.en.yaw[3] = std::f32::consts::FRAC_PI_2;
        enemy::remember(&mut w);
        let pitch = ((1.42f32 - EYE).atan2(3.0) / TAU * 65536.0) as i32;
        let yaw = ((-(-0.26f32)).atan2(3.0) / TAU * 65536.0) as i32 as u32 & 0xffff;
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw, pitch, view: 0 };
        step(&mut w, 0);
        assert_eq!(w.shots[0].kind, 3, "folata leaned head should be headshot");

        // Zampognaro headshot
        let mut w = ready();
        (w.players[0].x, w.players[0].z) = (15.0, 15.0);
        put_enemy(&mut w, 4, 15.0, 12.0, 500.0);
        w.en.kind[4] = kind::ZAMPOGNARO;
        enemy::remember(&mut w);
        let pitch = ((1.90f32 - EYE).atan2(3.0) / TAU * 65536.0) as i32;
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch, view: 0 };
        step(&mut w, 0);
        assert_eq!(w.shots[0].kind, 3, "zampognaro head should be headshot");
    }

    #[test]
    fn walls_and_desks_stop_what_they_should() {
        let mut w = ready();
        put_enemy(&mut w, 0, 15.0, 7.0, 90.0); // fuori, davanti alla finestra
        w.cmd[0].buttons = btn::FIRE;
        step(&mut w, 0);
        assert!(w.shots[0].kind >= 2, "dalla finestra si spara");
        w.players[0].x = 18.0;
        w.players[0].cooldown = 0.0;
        put_enemy(&mut w, 0, 18.0, 7.0, 90.0);
        w.cmd[0].buttons = 0;
        step(&mut w, 0);
        w.cmd[0].buttons = btn::FIRE;
        step(&mut w, 0);
        assert_eq!(w.shots[0].kind, 1, "il muro ferma il colpo");
    }

    /// Chi ha 130 ms di ritardo deve colpire ciò che vede, non dove il nemico è adesso.
    #[test]
    fn a_late_shot_hits_what_was_on_screen() {
        let mut w = ready();
        for t in 100..=110u32 {
            w.m.tick = t;
            put_enemy(&mut w, 0, 15.0 + (t - 100) as f32 * 0.2, 13.0, 90.0);
        }
        let mut shoot = |view: u32| {
            w.players[0].cooldown = 0.0;
            w.players[0].prev = 0;
            w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: -900, view };
            step(&mut w, 0);
            w.shots[0].kind
        };
        assert!(shoot(100 * 16) >= 2, "10 tick fa era davanti al mirino");
        assert!(shoot(110 * 16) < 2, "adesso non più");
        // Al tick 98 non c'era ancora: il client lo mostra già dove compare al 100, quindi lì si colpisce.
        assert!(shoot(99 * 16) >= 2, "appena comparso, ma già sullo schermo");

        // Il limite: 12 tick, cioè 200 ms. Davanti al mirino fino al tick `last`, poi di lato.
        let late = |last: u32, view: u32| {
            let mut w = ready();
            for t in 80..=110u32 {
                w.m.tick = t;
                put_enemy(&mut w, 0, if t <= last { 15.0 } else { 17.0 }, 13.0, 90.0);
            }
            w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: -900, view };
            step(&mut w, 0);
            w.shots[0].kind
        };
        assert!(late(98, 98 * 16) >= 2, "200 ms esatti valgono ancora");
        for view in [98 * 16, 96 * 16, 80 * 16, 5 * 16, 0] {
            assert!(late(97, view) < 2, "nessuno torna indietro di oltre 200 ms: vista {view}");
        }
    }

    #[test]
    fn a_slowing_weapon_halves_the_pace() {
        let walked = |slow: f32| {
            let mut w = ready();
            w.weapons[1].slow = slow;
            w.m.phase = phase::WAVE;
            put_enemy(&mut w, 0, 15.0, 11.0, 1000.0);
            w.en.speed[0] = 2.0;
            w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: -900, view: w.m.tick * 16 };
            step(&mut w, 0);
            assert!(w.shots[0].kind >= 2);
            for _ in 0..60 {
                enemy::tick(&mut w);
            }
            w.en.z[0] - 11.0
        };
        let (free, slowed) = (walked(0.0), walked(1.5));
        assert!(free > 1.5 && (slowed / free - 0.5).abs() < 0.02, "{slowed} contro {free}");
    }

    #[test]
    fn holding_fire_does_not_empty_a_semi_automatic() {
        let mut w = ready();
        w.cmd[0].buttons = btn::FIRE;
        for _ in 0..60 {
            step(&mut w, 0);
        }
        assert_eq!(w.players[0].mag[0], 9);
    }

    #[test]
    fn repairs_pay_only_up_to_the_cap() {
        let mut w = ready();
        (w.players[0].x, w.players[0].z) = (15.0, 11.0);
        w.cmd[0].buttons = btn::USE;
        for _ in 0..60 * 20 {
            w.panels[0] = w.panels[0].min(2);
            step(&mut w, 0);
        }
        assert_eq!(w.players[0].kwh, 400 + 80);
    }

    #[test]
    fn buying_needs_enough_energy() {
        let mut w = ready();
        (w.players[0].x, w.players[0].z) = (11.0, 18.0);
        w.cmd[0].buttons = btn::USE;
        step(&mut w, 0);
        assert_eq!(w.players[0].weapon, [1, 0]);
        w.players[0].kwh = 650;
        w.cmd[0].buttons = 0;
        step(&mut w, 0);
        w.cmd[0].buttons = btn::USE;
        step(&mut w, 0);
        assert_eq!((w.players[0].weapon, w.players[0].kwh, w.players[0].slot), ([1, 2], 150, 1));
    }

    fn pair() -> Box<World> {
        let mut w = crate::tests::test_world();
        enemy::join(&mut w, 0);
        enemy::join(&mut w, 1);
        enemy::start_match(&mut w, 1);
        w.m.phase = phase::WAVE;
        w.m.wave = 2;
        w.m.to_spawn = 5;
        w.m.spawn_t = 1e9;
        w
    }

    /// Un Brinato addosso al giocatore, finché non cade.
    fn knock_down(w: &mut World, i: usize) {
        put_enemy(w, 0, w.players[i].x, w.players[i].z - 1.0, 1e6);
        w.en.target[0] = i as u32;
        for _ in 0..60 * 20 {
            enemy::tick(w);
            if w.players[i].alive != life::UP {
                w.en.state[0] = st::FREE;
                return;
            }
        }
        panic!("non è caduto");
    }

    #[test]
    fn a_mate_revives_who_is_down() {
        let mut w = pair();
        w.players[1].x = 17.0; // a due metri: l'altro resta il bersaglio più vicino
        knock_down(&mut w, 0);
        assert_eq!((w.players[0].alive, w.players[1].alive), (life::DOWN, life::UP));
        let (kwh, left) = (w.players[1].kwh, w.players[0].down);
        w.players[1].x = 16.0;
        w.cmd[1].buttons = btn::USE | btn::FIRE;
        let mut n = 0;
        while w.players[0].alive == life::DOWN && n < 400 {
            step(&mut w, 1);
            enemy::tick(&mut w);
            n += 1;
        }
        assert!((208..=212).contains(&n), "3,5 s tenendo premuto, non {n} passi");
        assert!(w.players[0].down == 0.0 && left > 29.0, "mentre lo si aiuta il tempo non scorre");
        assert_eq!(w.players[0].hp, 50.0);
        assert_eq!(w.players[1].kwh - kwh, 60);
        assert_eq!(w.stats[1].aids, 1);
        assert_eq!(w.players[1].mag[0], 10, "chi rialza non spara");
    }

    #[test]
    fn letting_go_loses_the_progress() {
        let mut w = pair();
        w.players[1].x = 17.0;
        knock_down(&mut w, 0);
        w.players[1].x = 16.0;
        w.cmd[1].buttons = btn::USE;
        for _ in 0..150 {
            step(&mut w, 1);
            enemy::tick(&mut w);
        }
        assert!(w.players[0].help > 0.6);
        w.cmd[1].buttons = 0;
        for _ in 0..30 {
            step(&mut w, 1);
            enemy::tick(&mut w);
        }
        assert_eq!((w.players[0].help, w.players[1].fix, w.players[0].alive), (0.0, 0.0, life::DOWN));
    }

    #[test]
    fn down_you_shoot_but_do_not_move_and_time_runs_out() {
        let mut w = pair();
        w.players[1].x = 17.0;
        knock_down(&mut w, 0);
        let (x, z) = (w.players[0].x, w.players[0].z);
        w.cmd[0].view = (w.m.tick + 1) * 16;
        w.cmd[0].buttons = btn::FWD | btn::SPRINT;
        for _ in 0..30 {
            step(&mut w, 0);
        }
        w.cmd[0].buttons = btn::FWD | btn::FIRE;
        step(&mut w, 0);
        assert_eq!((w.players[0].x, w.players[0].z, w.players[0].mag[0]), (x, z, 9));
        put_enemy(&mut w, 0, x, z - 1.0, 1e6); // i Brinati lo ignorano
        w.en.target[0] = 0;
        w.players[1].x = 19.0;
        w.m.god = 1;
        for _ in 0..60 * 29 {
            enemy::tick(&mut w);
        }
        assert_eq!(w.players[0].alive, life::DOWN);
        for _ in 0..60 * 2 {
            enemy::tick(&mut w);
        }
        assert_eq!(w.players[0].alive, life::DEAD);
        assert_eq!(w.m.phase, phase::WAVE, "l'altro è ancora in piedi");
        enemy::begin_wave(&mut w, 3);
        assert_eq!((w.players[0].alive, w.players[0].weapon), (life::UP, [1, 0]));
    }

    /// Il client scopre cadute e rialzi con comandi già in volo: ripetendoli deve ritrovarsi dov'era.
    #[test]
    fn falling_and_rising_never_surprise_the_prediction() {
        const LAG: usize = 4; // passi tra il comando e il server, e tra il server e lo snapshot
        let (mut server, mut client) = (pair(), pair());
        client.m.authority = 0;
        server.players[1].x = 17.0;
        let (mut cmds, mut states) = (Vec::<Cmd>::new(), Vec::<(u32, usize, Player)>::new());
        let (mut stopped, mut moved) = (0, 0);
        for t in 0..400usize {
            if t >= LAG {
                let (tick, ack, own) = states[t - LAG];
                let old = (client.players[0].x, client.players[0].z);
                client.players[0] = own;
                for c in &cmds[ack..] {
                    client.cmd[0] = *c;
                    step(&mut client, 0);
                }
                let now = (client.players[0].x, client.players[0].z);
                assert!(t == LAG || (now.0 - old.0).hypot(now.1 - old.1) < 1e-5, "passo {t}: da {old:?} a {now:?}");
                // Gira in tondo a scatti. Lo snapshot appena arrivato è il massimo che può mostrare.
                let c = Cmd { buttons: btn::FWD | if t % 50 < 25 { btn::SPRINT } else { 0 }, yaw: (t as u32 * 900) & 0xffff, pitch: 0, view: tick * 16 };
                cmds.push(c);
                client.cmd[0] = c;
                step(&mut client, 0);
            }
            if t >= 2 * LAG {
                let was = (server.players[0].x, server.players[0].z);
                server.cmd[0] = cmds[t - 2 * LAG];
                step(&mut server, 0);
                let still = was == (server.players[0].x, server.players[0].z);
                stopped += (still && (150..250).contains(&t)) as u32;
                moved += (!still && t >= 250) as u32;
            }
            if t == 130 {
                let (x, z) = (server.players[0].x, server.players[0].z);
                enemy::strike_dmg(&mut server, 0, x, z, 1e6);
                assert_eq!(server.players[0].alive, life::DOWN);
            }
            if t == 230 {
                enemy::rise(&mut server, 0, 1);
            }
            enemy::tick(&mut server);
            states.push((server.m.tick, (t + 1).saturating_sub(2 * LAG), server.players[0]));
        }
        assert!(stopped > 75, "a terra si sta fermi: {stopped}");
        assert!(moved > 100, "rialzati si cammina: {moved}");
    }

    /// Un comando arrivato tardi urta i Brinati dov'erano sullo schermo, ma non può colpirli oltre i 200 ms.
    #[test]
    fn a_late_step_bumps_into_what_was_on_screen() {
        let walk_at = |now: u32| {
            let mut w = ready();
            (w.players[0].x, w.players[0].z) = (15.0, 15.0);
            for t in 100..=now {
                w.m.tick = t;
                put_enemy(&mut w, 0, 15.1 + (t - 100) as f32 * 0.1, 14.6, 90.0);
            }
            w.cmd[0] = Cmd { buttons: btn::FWD, yaw: 0, pitch: 0, view: 102 * 16 };
            step(&mut w, 0);
            ((w.players[0].x, w.players[0].z), w.view.x[0])
        };
        let (on_time, late) = (walk_at(104), walk_at(125));
        assert!(on_time.0.0 < 15.0, "l'urto sposta");
        assert_eq!(on_time.0, late.0);
        assert!((late.1 - 16.4).abs() < 0.01, "per i colpi la vista è di 12 tick fa: {}", late.1);
    }

    /// Un comando che dice di non aver visto la caduta non fa strisciare per sempre.
    #[test]
    fn an_old_view_does_not_keep_the_fallen_walking() {
        let mut w = pair();
        w.players[1].x = 17.0;
        knock_down(&mut w, 0);
        w.m.tick += HISTORY as u32 + 1;
        let (x, z) = (w.players[0].x, w.players[0].z);
        w.cmd[0] = Cmd { buttons: btn::FWD, yaw: 0, pitch: 0, view: 0 };
        for _ in 0..30 {
            step(&mut w, 0);
        }
        assert_eq!((w.players[0].x, w.players[0].z), (x, z));
    }

    #[test]
    fn nobody_standing_ends_the_match() {
        let mut w = pair();
        w.players[1].x = 17.0;
        knock_down(&mut w, 0);
        w.players[0].safe = 0.0;
        knock_down(&mut w, 1);
        enemy::tick(&mut w);
        assert_eq!(w.m.phase, phase::OVER);
    }

    #[test]
    fn the_rising_wave_does_not_push_enemies_into_a_doorway() {
        let mut w = pair();
        // Un ingresso a tutta altezza, come nell'Atrio: senza davanzale.
        w.map.boxes[2].flags = MOVE | PLAYER_ONLY;
        (w.players[0].x, w.players[0].z) = (15.0, 12.6);
        (w.players[1].x, w.players[1].z) = (15.0, 18.5);
        w.m.phase = phase::WAVE;
        w.m.alive = 1;
        w.en.state[0] = st::CHASE;
        (w.en.hp[0], w.en.max[0], w.en.speed[0]) = (500.0, 500.0, 3.0);
        (w.en.x[0], w.en.z[0]) = (15.0, 11.0);
        enemy::rise(&mut w, 0, 255);
        (w.players[0].x, w.players[0].z) = (15.0, 18.0);
        let mut nearest = f32::MAX;
        for _ in 0..360 {
            enemy::tick(&mut w);
            assert!(w.en.z[0] > 10.3, "nel vano: {}", w.en.z[0]);
            nearest = nearest.min((w.en.x[0] - 15.0).hypot(w.en.z[0] - 18.0));
        }
        assert_eq!(w.m.rescued, 0);
        assert!(nearest < 2.0, "non arriva: {nearest}");
    }

    #[test]
    fn who_loses_the_network_finds_everything_again() {
        let mut w = pair();
        w.players[1].kwh = 777;
        w.players[1].mag[0] = 3;
        let saved = w.players[1];
        enemy::away(&mut w, 1);
        for _ in 0..60 {
            enemy::tick(&mut w);
        }
        w.players[1] = saved;
        enemy::back(&mut w, 1);
        let p = w.players[1];
        assert_eq!((p.x, p.z, p.kwh, p.mag[0], p.alive, w.joined[1]), (saved.x, saved.z, 777, 3, life::UP, 1));
        assert!(p.safe > 2.0);
    }

    #[test]
    fn a_jump_rises_costs_breath_and_needs_a_fresh_press() {
        let mut w = ready();
        let go = |w: &mut World, buttons: u32| {
            w.cmd[0] = Cmd { buttons, yaw: 0, pitch: 0, view: w.m.tick * 16 };
            step(w, 0);
        };
        let (mut top, mut air) = (0.0f32, 0);
        for _ in 0..120 {
            go(&mut w, btn::JUMP); // tenuto premuto: un salto solo
            top = top.max(w.players[0].y);
            air += w.players[0].air;
        }
        assert!(top > 0.48 && top <= w.cfg.jump_h, "altezza {top}");
        assert!((25..35).contains(&air), "in aria per {air} passi");
        assert_eq!((w.players[0].y, w.players[0].air), (0.0, 0));

        // Senza fiato non ci si stacca, e in aria non si salta di nuovo.
        w.players[0].stamina = w.cfg.jump_cost * 0.5;
        go(&mut w, 0);
        go(&mut w, btn::JUMP);
        assert_eq!(w.players[0].air, 0);
        w.players[0].stamina = 1.0;
        go(&mut w, 0);
        go(&mut w, btn::JUMP);
        let left = w.players[0].stamina;
        go(&mut w, 0);
        go(&mut w, btn::JUMP);
        assert!(w.players[0].stamina >= left, "il secondo salto in aria non deve partire");
    }

    #[test]
    fn nobody_gets_onto_a_desk() {
        // La scrivania del mondo di prova: 12-13,5 per 14-15,5, alta 0,76.
        let mut w = ready();
        for turn in 0..24 {
            let a = turn as f32 / 24.0 * TAU;
            for gap in [0.9, 1.3, 1.8] {
                let p = &mut w.players[0];
                (p.x, p.z, p.vx, p.vz, p.y, p.air) = (12.75 + a.sin() * (0.75 + gap), 14.75 + a.cos() * (0.75 + gap), 0.0, 0.0, 0.0, 0);
                for t in 0..100 {
                    w.players[0].stamina = 1.0;
                    // Corre verso il centro e salta ogni volta che può.
                    let (dx, dz) = (12.75 - w.players[0].x, 14.75 - w.players[0].z);
                    let yaw = ((-dx).atan2(-dz).rem_euclid(TAU) / TAU * 65536.0) as u32 & 0xffff;
                    w.cmd[0] = Cmd { buttons: btn::FWD | btn::SPRINT | if t % 2 == 0 { btn::JUMP } else { 0 }, yaw, pitch: 0, view: w.m.tick * 16 };
                    step(&mut w, 0);
                    let p = &w.players[0];
                    let inside = p.x > 12.0 - 0.3 && p.x < 13.5 + 0.3 && p.z > 14.0 - 0.3 && p.z < 15.5 + 0.3;
                    let corner = (p.x - p.x.clamp(12.0, 13.5)).hypot(p.z - p.z.clamp(14.0, 15.5)) >= 0.34;
                    assert!(!inside || corner, "sulla scrivania a {}, {} quota {}", p.x, p.z, p.y);
                    assert!(p.air != 0 || p.y == 0.0, "fermo a {} m da terra", p.y);
                }
            }
        }
    }

    fn give_chainsaw(w: &mut World) {
        w.weapons[3] = Weapon {
            damage: 65.0, head: 1.0, pellets: 1.0, spread: 0.06, spread_aim: 0.04, bloom: 0.0, gap: 0.08,
            mag: 100.0, reserve: 200.0, reload: 2.3, auto: 1.0, range: 2.45, knock: 1.8, cost: 0.0, ammo_cost: 0.0,
            kick: 0.004, burst: 1.0, burst_gap: 0.0, pierce: 1.0, pin: 0.22, cone: 0.78, slow: 0.0, solar: 0.0,
            gift: 0.9, splash: 0.0, rocket: 0.0, chain: 0.0, chain_range: 0.0, overheat: 4.0, cool_lock: 3.5, heavy: 0.65, pvp_damage: 24.0, pvp_head: 1.0,
        };
        let p = &mut w.players[0];
        p.weapon = [1, 3];
        p.mag = [10, 100];
        p.reserve = [90, 200];
        p.slot = 1;
        p.swap = 0.0;
    }

    #[test]
    fn chainsaw_cleaves_front_arc_and_slows_movement() {
        let mut w = ready();
        give_chainsaw(&mut w);
        (w.players[0].x, w.players[0].z) = (15.0, 16.0);
        // Due nemici nell'arco frontale, uno troppo lontano, uno alle spalle.
        put_enemy(&mut w, 0, 15.0, 14.3, 120.0);
        put_enemy(&mut w, 1, 15.8, 14.6, 120.0);
        put_enemy(&mut w, 2, 15.0, 12.5, 120.0);
        put_enemy(&mut w, 3, 15.0, 17.5, 120.0);

        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: 0, view: w.m.tick * 16 };
        step(&mut w, 0);
        assert!(w.en.hp[0] < 60.0 && w.en.hp[1] < 60.0, "colpisce entrambi davanti: {} {}", w.en.hp[0], w.en.hp[1]);
        assert_eq!(w.en.hp[2], 120.0, "oltre la portata della lama");
        assert_eq!(w.en.hp[3], 120.0, "alle spalle non viene colpito");

        // Continua a tagliare: li elimina rapidamente.
        for _ in 0..8 {
            step(&mut w, 0);
        }
        assert_eq!((w.en.state[0], w.en.state[1]), (st::FREE, st::FREE));

        // Velocità ridotta mentre la motosega è attiva rispetto alla camminata normale.
        let mut walk_only = ready();
        give_chainsaw(&mut walk_only);
        walk_only.cmd[0] = Cmd { buttons: btn::FWD, yaw: 0, pitch: 0, view: 0 };
        for _ in 0..30 {
            step(&mut walk_only, 0);
        }
        let normal_v = walk_only.players[0].vz.abs();

        let mut saw_walk = ready();
        give_chainsaw(&mut saw_walk);
        saw_walk.cmd[0] = Cmd { buttons: btn::FWD | btn::FIRE, yaw: 0, pitch: 0, view: 0 };
        for _ in 0..30 {
            step(&mut saw_walk, 0);
        }
        let saw_v = saw_walk.players[0].vz.abs();
        assert!(saw_v < normal_v * 0.72 && saw_v > normal_v * 0.55, "attesa velocità ridotta: {saw_v} vs {normal_v}");
    }

    #[test]
    fn chainsaw_overheats_locks_out_cools_down_and_allows_swap() {
        let mut w = ready();
        give_chainsaw(&mut w);
        // Rilasciando prima del limite si raffredda senza andare in blocco.
        w.cmd[0] = Cmd { buttons: btn::FIRE, yaw: 0, pitch: 0, view: 0 };
        for _ in 0..120 {
            step(&mut w, 0);
        }
        let mid_heat = w.players[0].heat;
        assert!(mid_heat > 0.45 && mid_heat < 0.55 && w.players[0].overheated == 0.0, "calore {mid_heat}");
        w.cmd[0].buttons = 0;
        for _ in 0..90 {
            step(&mut w, 0);
        }
        assert!(w.players[0].heat < mid_heat && w.players[0].overheated == 0.0);

        // Tenuta attiva fino al limite: surriscalda, emette evento e blocca gli spari.
        w.players[0].heat = 0.0;
        w.players[0].mag[1] = 100;
        w.event_n = 0;
        w.cmd[0].buttons = btn::FIRE;
        let mut overheated_ev = false;
        for _ in 0..245 {
            step(&mut w, 0);
            if w.events[..w.event_n as usize].iter().any(|e| e.kind == ev::OVERHEAT) {
                overheated_ev = true;
            }
            w.event_n = 0;
        }
        assert!(overheated_ev, "deve emettere ev::OVERHEAT");
        assert!(w.players[0].overheated > 3.0, "blocco attivo: {}", w.players[0].overheated);

        let mag_locked = w.players[0].mag[1];
        for _ in 0..30 {
            step(&mut w, 0);
        }
        assert_eq!(w.players[0].mag[1], mag_locked, "da surriscaldata non deve tagliare");

        // Cambiare arma durante il surriscaldamento lascia sparare l'altra e raffredda in sottofondo.
        w.cmd[0].buttons = btn::SWAP;
        step(&mut w, 0);
        assert_eq!(w.players[0].slot, 0);
        w.cmd[0].buttons = 0;
        for _ in 0..30 {
            step(&mut w, 0);
        }
        let mag0 = w.players[0].mag[0];
        w.cmd[0].buttons = btn::FIRE;
        step(&mut w, 0);
        assert_eq!(w.players[0].mag[0], mag0 - 1, "la pistola funziona anche con la motosega surriscaldata");

        // Dopo il tempo di raffreddamento totale torna utilizzabile.
        w.cmd[0].buttons = btn::SWAP;
        step(&mut w, 0);
        w.cmd[0].buttons = 0;
        for _ in 0..180 {
            step(&mut w, 0);
        }
        assert_eq!((w.players[0].overheated, w.players[0].heat), (0.0, 0.0));
        let before = w.players[0].mag[1];
        w.cmd[0].buttons = btn::FIRE;
        step(&mut w, 0);
        assert_eq!(w.players[0].mag[1], before - 1, "raffreddata torna attiva");
    }

}
