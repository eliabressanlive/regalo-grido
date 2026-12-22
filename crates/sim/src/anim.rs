//! Pose procedurali, solo per il client. Scrive matrici e colori pronti per le istanze:
//! tutto il branco è un'unica chiamata di disegno, più una per le luminarie.

use crate::*;

const BODIES: usize = MAX_ENEMIES + MAX_PLAYERS;
const PARTS: usize = 11;
const LIGHTS: usize = 9;
/// Le ultime due sono gli occhi: dicono da che parte guarda, e non si spengono.
const WRAP: usize = LIGHTS - 2;
pub const SHADOWS: usize = 12;

#[repr(C)]
pub struct Anim {
    pub mats: [[f32; 16]; BODIES * PARTS],
    pub colors: [[f32; 3]; BODIES * PARTS],
    pub parts: u32,
    pub light_mats: [[f32; 16]; MAX_ENEMIES * LIGHTS],
    pub light_colors: [[f32; 3]; MAX_ENEMIES * LIGHTS],
    pub lights: u32,
    /// Corpi più vicini alla camera, per le sagome sul vetro: x, z, altezza, apertura delle braccia.
    pub sil: [[f32; 4]; SHADOWS],
    pub sil_n: u32,
    /// Quota di ciascuna sagoma.
    pub sil_y: [f32; SHADOWS],
    /// Compagni da disegnare, scritti da JavaScript.
    pub px: [f32; MAX_PLAYERS],
    pub pz: [f32; MAX_PLAYERS],
    pub py: [f32; MAX_PLAYERS],
    pub pyaw: [f32; MAX_PLAYERS],
    pub ppitch: [f32; MAX_PLAYERS],
    /// 0 nascosto, 1 in piedi, 2 a terra.
    pub pshow: [u32; MAX_PLAYERS],
    pub pcolor: [[f32; 3]; MAX_PLAYERS],
    last_x: [f32; BODIES],
    last_z: [f32; BODIES],
    stride: [f32; BODIES],
    pace: [f32; BODIES],
    seen: [u32; BODIES],
    since: [f32; BODIES],
}

struct Rig<'a> {
    mats: &'a mut [[f32; 16]],
    colors: &'a mut [[f32; 3]],
    n: usize,
    x: f32,
    y: f32,
    z: f32,
    s: f32,
    c: f32,
    size: f32,
}

impl Rig<'_> {
    /// Un segmento: parte da `joint`, inclinato di `a` in avanti, lungo `len`. Restituisce l'altro capo.
    /// `down` per gli arti, che pendono; il busto invece sale.
    fn bone(&mut self, joint: [f32; 3], a: f32, len: f32, w: f32, d: f32, down: bool, color: [f32; 3]) -> [f32; 3] {
        let (sa, ca) = a.sin_cos();
        let dir = if down { -1.0 } else { 1.0 };
        let end = [joint[0], joint[1] + dir * ca * len, joint[2] + dir * sa * len];
        let mid = [joint[0], (joint[1] + end[1]) / 2.0, (joint[2] + end[2]) / 2.0];
        let (s, c, k) = (self.s, self.c, self.size);
        let (wx, wy, wz) = (w * k, len * k, d * k);
        self.mats[self.n] = [
            c * wx, 0.0, -s * wx, 0.0,
            s * sa * wy, ca * wy, c * sa * wy, 0.0,
            s * ca * wz, -sa * wz, c * ca * wz, 0.0,
            self.x + (c * mid[0] + s * mid[2]) * k, self.y + mid[1] * k, self.z + (c * mid[2] - s * mid[0]) * k, 1.0,
        ];
        self.colors[self.n] = color;
        self.n += 1;
        end
    }
}

const HUES: [[f32; 3]; 4] = [[1.0, 0.16, 0.12], [0.15, 0.95, 0.3], [1.0, 0.68, 0.18], [0.3, 0.6, 1.0]];

fn noise(a: usize, b: u32) -> f32 {
    let h = (a as u32 * 73 + b * 151 + 17).wrapping_mul(0x9E37_79B1);
    (h >> 16) as f32 / 65536.0
}

pub fn animate(w: &mut World, dt: f32, cam_x: f32, cam_y: f32, cam_z: f32) {
    let an = &mut w.anim;
    let (mut n, mut lights) = (0, 0);
    let mut near = [(f32::MAX, [0.0f32; 4], 0.0f32); SHADOWS];
    for b in 0..BODIES {
        let foe = b < MAX_ENEMIES;
        let (x, base, z, yaw, state, key) = if foe {
            (w.view.x[b], w.view.y[b], w.view.z[b], w.view.yaw[b], w.view.state[b], w.view.state[b] | w.view.generation[b] << 8)
        } else {
            let i = b - MAX_ENEMIES;
            (an.px[i], an.py[i], an.pz[i], an.pyaw[i], if an.pshow[i] != 0 { st::CHASE } else { st::FREE }, an.pshow[i])
        };
        if an.seen[b] != key {
            // Un altro nemico nello stesso posto: niente falcata fantasma da un capo all'altro.
            if an.seen[b] >> 8 != key >> 8 || an.seen[b] & 255 == st::FREE {
                (an.last_x[b], an.last_z[b], an.pace[b]) = (x, z, 0.0);
            }
            an.seen[b] = key;
            an.since[b] = 0.0;
        }
        if state == st::FREE {
            continue;
        }
        an.since[b] += dt;
        let walked = (x - an.last_x[b]).hypot(z - an.last_z[b]);
        (an.last_x[b], an.last_z[b]) = (x, z);
        let speed = (walked / dt.max(1e-3)).min(8.0);
        an.pace[b] += (speed - an.pace[b]) * (dt * 10.0).min(1.0);
        an.stride[b] += walked * (3.4 - 0.2 * an.pace[b].min(6.0));
        let (pace, swing, t) = (an.pace[b], an.stride[b].sin(), an.since[b]);

        let g = if foe { w.view.generation[b] } else { 0 };
        let size = if foe { 0.94 + 0.12 * noise(b, g) } else { 1.0 };
        let hop = if state == st::CLIMB { (t * 3.1).min(3.14).sin() * 0.75 } else { 0.0 };
        let fallen = !foe && state != st::FREE && an.pshow[b - MAX_ENEMIES] == 2;
        let bob = (an.stride[b] * 2.0).cos().abs() * 0.03 * pace.min(4.0);
        let (s, c) = yaw.sin_cos();
        let mut rig = Rig { mats: &mut an.mats, colors: &mut an.colors, n, x, y: base + if fallen { -0.66 } else { hop + bob }, z, s, c, size };

        let stride = (0.25 + pace * 0.13).min(0.95) * (pace / 0.6).min(1.0);
        let run = ((pace - 2.0) / 3.0).clamp(0.0, 1.0);
        // Busto, braccia e testa raccontano cosa sta per succedere.
        let (lean, arm_l, arm_r, fore, tilt) = if fallen {
            // Seduto, una mano sull'arma e l'altra alzata a chiedere aiuto.
            let p = an.ppitch[b - MAX_ENEMIES];
            (0.3, 2.7 + (t * 5.0).sin() * 0.25, 1.2 + p, 0.1, 0.0)
        } else if !foe {
            let p = an.ppitch[b - MAX_ENEMIES];
            (-0.05, 1.35 + p, 1.35 + p, 0.12, p * 0.6)
        } else {
            let sway = (t * 2.1 + b as f32).sin() * 0.06;
            match state {
                st::TEAR => {
                    let pull = (t * 5.2 + b as f32).sin();
                    (-0.2 - 0.12 * pull, 1.9 + 0.45 * pull, 1.9 - 0.45 * pull, 0.2, 0.1)
                }
                st::DROP => (0.15, 2.7, 2.6, 0.2, -0.2),
                st::CLIMB => (-0.9, 1.7, 1.5, 0.3, 0.5),
                st::WINDUP => {
                    let k = (t / 0.34).min(1.0);
                    (0.12 * k, 1.2 + 1.6 * k, 1.1 + 1.7 * k, 0.3, 0.15)
                }
                st::RECOVER => {
                    let k = (t / 0.12).min(1.0);
                    (-0.45 * k, 2.8 - 2.2 * k, 2.8 - 2.1 * k, 0.1, -0.1)
                }
                _ => {
                    let up = 0.75 + 0.5 * run;
                    (-0.14 - 0.24 * run + sway, up + swing * 0.3 + sway, up - swing * 0.3 - sway, 0.35 + 0.2 * run, sway)
                }
            }
        };

        let ice = if foe {
            let v = 0.75 + 0.25 * noise(b, g + 3);
            [0.2 * v, 0.36 * v, 0.5 * v]
        } else {
            an.pcolor[b - MAX_ENEMIES]
        };
        let dark = ice.map(|v| v * 0.55);
        let pale = if foe { [0.42, 0.66, 0.8] } else { [0.85, 0.66, 0.52] };

        for (side, q) in [(-1.0, swing), (1.0, -swing)] {
            let thigh = if fallen { 1.45 } else { q * stride + if state == st::CLIMB { 0.9 } else { 0.0 } };
            let bend = if fallen { 0.15 } else { (0.15 + ((an.stride[b] * side + 1.2).sin().max(0.0)) * stride * 1.2).min(1.4) };
            let knee = rig.bone([0.1 * side, 0.86, 0.0], thigh, 0.43, 0.15, 0.17, true, dark);
            rig.bone(knee, thigh - bend, 0.44, 0.12, 0.14, true, dark);
        }
        let neck = rig.bone([0.0, 0.84, 0.0], lean, 0.6, 0.4, 0.23, false, ice);
        let head = [0.0, neck[1] + 0.03, neck[2] - 0.02];
        rig.bone(head, lean * 0.3 + tilt, 0.25, 0.2, 0.22, false, pale);
        for (side, a) in [(-1.0, arm_l), (1.0, arm_r)] {
            let elbow = rig.bone([0.25 * side, neck[1] - 0.06, neck[2]], a, 0.3, 0.1, 0.11, true, ice);
            rig.bone(elbow, a + fore, 0.32, 0.085, 0.09, true, if foe { pale } else { ice });
        }
        n = rig.n;

        if foe {
            // Le luminarie sono la barra della vita: si spengono un pezzo alla volta.
            let lit = (w.view.hp[b] * WRAP as f32).ceil() as usize;
            for l in 0..LIGHTS {
                let eye = l >= WRAP;
                let f = (l as f32 / (WRAP - 1) as f32).min(1.0);
                let a = f * 7.5 + b as f32;
                let (sa, ca) = a.sin_cos();
                let up = 0.12 + f * 0.46;
                let (lx, ly, lz) = if eye {
                    ((l - WRAP) as f32 * 0.1 - 0.05, head[1] + 0.15, head[2] - 0.13)
                } else {
                    (ca * 0.23, 0.84 + up, sa * 0.15 - up * lean.sin().abs())
                };
                let k = if eye { 0.016 } else { 0.045 } * size;
                an.light_mats[lights] = [
                    k, 0.0, 0.0, 0.0, 0.0, k, 0.0, 0.0, 0.0, 0.0, k, 0.0,
                    x + (c * lx + s * lz) * size, base + hop + bob + ly * size, z + (c * lz - s * lx) * size, 1.0,
                ];
                an.light_colors[lights] = if eye { [0.5, 0.95, 1.3] } else if l < lit { HUES[(l + b) % 4] } else { [0.0; 3] };
                lights += 1;
            }
        }

        // Sul vetro contano soprattutto quelli ancora fuori: hanno la precedenza, i compagni no.
        let weight = if !foe { 3.0 } else if state <= st::CLIMB { 0.2 } else { 1.0 };
        let d = ((x - cam_x).powi(2) + (z - cam_z).powi(2) + (base - cam_y).powi(2) * 4.0) * weight;
        if d > 0.05 && d < near[SHADOWS - 1].0 {
            near[SHADOWS - 1] = (d, [x, z, if fallen { 1.05 } else { hop + 1.74 * size }, if arm_l > 1.6 { 1.0 } else { 0.0 }], base);
            let mut k = SHADOWS - 1;
            while k > 0 && near[k].0 < near[k - 1].0 {
                near.swap(k, k - 1);
                k -= 1;
            }
        }
    }
    an.parts = n as u32;
    an.lights = lights as u32;
    an.sil_n = near.iter().filter(|s| s.0 < f32::MAX).count() as u32;
    for (k, s) in near.iter().enumerate() {
        an.sil[k] = s.1;
        an.sil_y[k] = s.2;
    }
}
