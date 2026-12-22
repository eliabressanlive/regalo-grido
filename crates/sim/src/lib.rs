//! Core di simulazione. Lo stesso WASM gira sul server (autorità) e sul client (predizione).
//!
//! Tutto lo stato sta in `World`, fatto solo di parole da 32 bit: JavaScript lo legge e lo
//! scrive con viste tipizzate. Se cambi l'ordine dei campi, aggiorna `packages/sim/sim.ts`.

use std::cell::UnsafeCell;

pub const MAX_PLAYERS: usize = 4;
pub const DT: f32 = 1.0 / 60.0;

pub const FWD: u32 = 1;
pub const BACK: u32 = 2;
pub const LEFT: u32 = 4;
pub const RIGHT: u32 = 8;
pub const SPRINT: u32 = 16;

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Config {
    pub walk: f32,
    pub sprint: f32,
    pub sprint_secs: f32,
    pub regen_secs: f32,
    pub accel: f32,
    pub radius: f32,
}

#[repr(C)]
#[derive(Clone, Debug)]
pub struct World {
    pub buttons: [u32; MAX_PLAYERS],
    /// Angolo di vista in 65536-esimi di giro: identico su client e server.
    pub yaw: [u32; MAX_PLAYERS],
    pub active: [u32; MAX_PLAYERS],
    pub px: [f32; MAX_PLAYERS],
    pub pz: [f32; MAX_PLAYERS],
    pub vx: [f32; MAX_PLAYERS],
    pub vz: [f32; MAX_PLAYERS],
    /// 1 = riposato, 0 = senza fiato.
    pub stamina: [f32; MAX_PLAYERS],
    pub cfg: Config,
}

/// Stanza di prova: x1, z1, x2, z2, altezza. Il client disegna questi stessi volumi.
pub static BOXES: [[f32; 5]; 8] = [
    [-8.5, -10.5, 8.5, -10.0, 4.0],
    [-8.5, 10.0, 8.5, 10.5, 4.0],
    [-8.5, -10.0, -8.0, 10.0, 4.0],
    [8.0, -10.0, 8.5, 10.0, 4.0],
    [-4.5, -4.5, -3.5, -3.5, 4.0],
    [3.5, -4.5, 4.5, -3.5, 4.0],
    [-3.0, 3.0, 0.0, 4.4, 0.8],
    [3.0, 4.0, 4.4, 7.0, 0.8],
];

const SPAWN: [[f32; 2]; MAX_PLAYERS] = [[-1.5, 0.0], [1.5, 0.0], [-1.5, 1.5], [1.5, 1.5]];

impl World {
    pub const fn new() -> Self {
        World {
            buttons: [0; MAX_PLAYERS],
            yaw: [0; MAX_PLAYERS],
            active: [0; MAX_PLAYERS],
            px: [0.0; MAX_PLAYERS],
            pz: [0.0; MAX_PLAYERS],
            vx: [0.0; MAX_PLAYERS],
            vz: [0.0; MAX_PLAYERS],
            stamina: [0.0; MAX_PLAYERS],
            cfg: Config { walk: 0.0, sprint: 0.0, sprint_secs: 1.0, regen_secs: 1.0, accel: 0.0, radius: 0.0 },
        }
    }

    pub fn join(&mut self, i: usize) {
        self.buttons[i] = 0;
        self.yaw[i] = 0;
        self.active[i] = 1;
        [self.px[i], self.pz[i]] = SPAWN[i];
        self.vx[i] = 0.0;
        self.vz[i] = 0.0;
        self.stamina[i] = 1.0;
    }

    pub fn leave(&mut self, i: usize) {
        self.active[i] = 0;
    }

    /// Avanza un giocatore di un comando. Un comando vale sempre un passo da 1/60 s:
    /// è ciò che permette al client di ripetere i passi e ottenere lo stesso risultato.
    pub fn step_player(&mut self, i: usize) {
        if self.active[i] == 0 {
            return;
        }
        let c = self.cfg;
        let b = self.buttons[i];
        let axis = |pos: u32, neg: u32| ((b & pos != 0) as i32 - (b & neg != 0) as i32) as f32;
        let (mut f, mut r) = (axis(FWD, BACK), axis(RIGHT, LEFT));
        if f != 0.0 && r != 0.0 {
            f *= std::f32::consts::FRAC_1_SQRT_2;
            r *= std::f32::consts::FRAC_1_SQRT_2;
        }

        let sprinting = b & SPRINT != 0 && f > 0.0 && self.stamina[i] > 0.0;
        let delta = if sprinting { -DT / c.sprint_secs } else { DT / c.regen_secs };
        self.stamina[i] = (self.stamina[i] + delta).clamp(0.0, 1.0);

        let speed = if sprinting { c.sprint } else { c.walk };
        let a = (self.yaw[i] & 0xffff) as f32 * (std::f32::consts::TAU / 65536.0);
        let (s, k) = a.sin_cos();
        // Angolo 0 guarda verso -Z, come la camera di Three.js.
        let tx = (-s * f + k * r) * speed;
        let tz = (-k * f - s * r) * speed;
        let blend = (c.accel * DT).min(1.0);
        self.vx[i] += (tx - self.vx[i]) * blend;
        self.vz[i] += (tz - self.vz[i]) * blend;

        let mut x = self.px[i] + self.vx[i] * DT;
        let mut z = self.pz[i] + self.vz[i] * DT;
        // Due passate: la seconda sistema gli angoli tra due volumi.
        for _ in 0..2 {
            for b in &BOXES {
                push_out(&mut x, &mut z, c.radius, b);
            }
        }
        // La velocità segue lo spostamento reale, così si scivola lungo i muri.
        self.vx[i] = (x - self.px[i]) / DT;
        self.vz[i] = (z - self.pz[i]) / DT;
        self.px[i] = x;
        self.pz[i] = z;
    }

    /// Impronta dello stato, per confrontare Node e browser bit per bit.
    pub fn hash(&self) -> u32 {
        let mut h = 0x811c_9dc5u32;
        for field in [&self.px, &self.pz, &self.vx, &self.vz, &self.stamina] {
            for v in field {
                h = (h ^ v.to_bits()).wrapping_mul(0x0100_0193);
            }
        }
        h
    }
}

impl Default for World {
    fn default() -> Self {
        Self::new()
    }
}

/// Spinge un cerchio fuori da un rettangolo, lungo la via più corta.
fn push_out(x: &mut f32, z: &mut f32, r: f32, b: &[f32; 5]) {
    let nx = x.clamp(b[0], b[2]);
    let nz = z.clamp(b[1], b[3]);
    let (dx, dz) = (*x - nx, *z - nz);
    let d2 = dx * dx + dz * dz;
    if d2 >= r * r {
        return;
    }
    if d2 > 1e-10 {
        let d = d2.sqrt();
        *x = nx + dx / d * r;
        *z = nz + dz / d * r;
        return;
    }
    // Centro dentro il volume: esce dal lato più vicino.
    let sides = [*x - b[0], b[2] - *x, *z - b[1], b[3] - *z];
    let min = sides.iter().copied().fold(f32::MAX, f32::min);
    if min == sides[0] {
        *x = b[0] - r;
    } else if min == sides[1] {
        *x = b[2] + r;
    } else if min == sides[2] {
        *z = b[1] - r;
    } else {
        *z = b[3] + r;
    }
}

// ---- Interfaccia WASM ----

struct Shared(UnsafeCell<World>);
// SAFETY: il modulo WASM è a thread singolo e ogni funzione esportata termina prima della successiva.
unsafe impl Sync for Shared {}
static WORLD: Shared = Shared(UnsafeCell::new(World::new()));

fn world() -> &'static mut World {
    // SAFETY: vedi sopra; nessuna funzione esportata ne chiama un'altra.
    unsafe { &mut *WORLD.0.get() }
}

#[unsafe(no_mangle)]
pub extern "C" fn world_ptr() -> *mut World {
    WORLD.0.get()
}
#[unsafe(no_mangle)]
pub extern "C" fn world_words() -> usize {
    size_of::<World>() / 4
}
#[unsafe(no_mangle)]
pub extern "C" fn boxes_ptr() -> *const [f32; 5] {
    BOXES.as_ptr()
}
#[unsafe(no_mangle)]
pub extern "C" fn boxes_len() -> usize {
    BOXES.len()
}
#[unsafe(no_mangle)]
pub extern "C" fn join(i: usize) {
    if i < MAX_PLAYERS {
        world().join(i);
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn leave(i: usize) {
    if i < MAX_PLAYERS {
        world().leave(i);
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn step_player(i: usize) {
    if i < MAX_PLAYERS {
        world().step_player(i);
    }
}
#[unsafe(no_mangle)]
pub extern "C" fn state_hash() -> u32 {
    world().hash()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn world_with_player() -> World {
        let mut w = World::new();
        w.cfg = Config { walk: 4.2, sprint: 6.4, sprint_secs: 4.0, regen_secs: 6.0, accel: 14.0, radius: 0.35 };
        w.join(0);
        w
    }

    #[test]
    fn walks_forward_at_walking_speed() {
        let mut w = world_with_player();
        w.buttons[0] = FWD;
        for _ in 0..60 {
            w.step_player(0);
        }
        assert!((w.vz[0] + 4.2).abs() < 0.05, "vz = {}", w.vz[0]);
        assert!(w.vx[0].abs() < 1e-3);
    }

    #[test]
    fn diagonal_is_not_faster() {
        let mut w = world_with_player();
        w.buttons[0] = FWD | RIGHT;
        for _ in 0..45 {
            w.step_player(0);
        }
        assert!(w.vx[0].hypot(w.vz[0]) <= 4.21);
    }

    #[test]
    fn sprint_runs_out() {
        let mut w = world_with_player();
        w.buttons[0] = FWD | SPRINT;
        for _ in 0..239 {
            w.step_player(0);
        }
        assert!(w.stamina[0] > 0.0);
        for _ in 0..3 {
            w.step_player(0);
        }
        assert!(w.stamina[0] < 0.01);
    }

    #[test]
    fn nobody_leaves_the_room() {
        let mut w = world_with_player();
        let mut rng = 0x1234_5678u32;
        for t in 0..1_000_000u32 {
            if t % 20 == 0 {
                rng ^= rng << 13;
                rng ^= rng >> 17;
                rng ^= rng << 5;
                w.buttons[0] = rng & 31;
                w.yaw[0] = rng >> 16;
            }
            w.step_player(0);
            let (x, z) = (w.px[0], w.pz[0]);
            assert!(x.abs() <= 7.651 && z.abs() <= 9.651, "fuori a t={t}: {x}, {z}");
            for b in &BOXES {
                let (dx, dz) = (x - x.clamp(b[0], b[2]), z - z.clamp(b[1], b[3]));
                assert!(dx.hypot(dz) > 0.34, "dentro un volume a t={t}: {x}, {z}");
            }
        }
    }
}
