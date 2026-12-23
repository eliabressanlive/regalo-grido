//! Pose procedurali, solo per il client.
//! - Compagni: cubi istanziati (`mats`, `colors`, `parts`).
//! - Brinati (3 categorie): matrici di skinning 3×4 row-major (`bone_mats`, calcolate in `brinati`), più luci e sagome sul vetro.

use crate::foe_data::{EYES, LAMPS};
use crate::*;

const PARTS: usize = 11;
/// Ossa dei compagni; quelle dei Brinati stanno in `foe_data`.
const BONES: usize = 11;
const LIGHTS: usize = 9;
/// Le ultime due sono gli occhi: dicono da che parte guarda, e non si spengono.
const WRAP: usize = LIGHTS - 2;
pub const SHADOWS: usize = 12;

const BODY_HEIGHT: [f32; 3] = [1.76, 1.60, 2.05];

/// Pivot canonici per le 6 skin dei giocatori (devono coincidere con `scripts/skin.ts` / `assets/skin.bin`).
const PIVOTS_PLAYER: [[f32; 3]; BONES] = [
    [0.0, 0.88, 0.0],   // 0: torso
    [0.0, 1.48, 0.0],   // 1: head
    [-0.23, 1.38, 0.0], // 2: upper arm L
    [-0.25, 1.09, 0.0], // 3: lower arm L
    [0.23, 1.38, 0.0],  // 4: upper arm R
    [0.25, 1.09, 0.0],  // 5: lower arm R
    [-0.10, 0.86, 0.0], // 6: thigh L
    [-0.10, 0.44, 0.0], // 7: shin L
    [0.10, 0.86, 0.0],  // 8: thigh R
    [0.10, 0.44, 0.0],  // 9: shin R
    [0.0, 1.48, 0.0],   // 10: head accessory (cap / fedora / visor / braids)
];

#[repr(C)]
pub struct Anim {
    pub mats: [[f32; 16]; (MAX_ENEMIES + MAX_PLAYERS) * PARTS],
    pub colors: [[f32; 3]; (MAX_ENEMIES + MAX_PLAYERS) * PARTS],
    pub parts: u32,
    pub light_mats: [[f32; 16]; MAX_ENEMIES * LIGHTS],
    pub light_colors: [[f32; 3]; MAX_ENEMIES * LIGHTS],
    pub lights: u32,
    /// Matrici skinning 3×4 row-major per osso: 21 ossa × 32 nemici.
    pub bone_mats: [[f32; 12]; MAX_ENEMIES * foe_data::BONES],
    /// Matrici skinning 3×4 row-major per osso: 11 ossa × 6 giocatori (skin).
    pub pbone_mats: [[f32; 12]; MAX_PLAYERS * BONES],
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
    /// 0 nascosto, 1 in piedi, 2 a terra, 3 accovacciato.
    pub pshow: [u32; MAX_PLAYERS],
    pub pcolor: [[f32; 3]; MAX_PLAYERS],
    /// Secondi che restano al gesto del lancio: li mette JavaScript all'arrivo dell'evento.
    pub pthrow: [f32; MAX_PLAYERS],
    /// Quanto è accovacciato ogni compagno: la rete dice solo sì o no.
    low: [f32; MAX_PLAYERS],
    last_x: [f32; MAX_ENEMIES + MAX_PLAYERS],
    last_z: [f32; MAX_ENEMIES + MAX_PLAYERS],
    stride: [f32; MAX_ENEMIES + MAX_PLAYERS],
    pace: [f32; MAX_ENEMIES + MAX_PLAYERS],
    seen: [u32; MAX_ENEMIES + MAX_PLAYERS],
    since: [f32; MAX_ENEMIES + MAX_PLAYERS],
    foes: [brinati::Foe; MAX_ENEMIES],
}

/// Matrice affine 3×4 row-major: `[r00,r01,r02,tx, r10,r11,r12,ty, r20,r21,r22,tz]`.
#[inline]
fn m34_mul(a: [f32; 12], b: [f32; 12]) -> [f32; 12] {
    [
        a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
        a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
        a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
        a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],
        a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
        a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
        a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
        a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],
        a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
        a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
        a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
        a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11],
    ]
}

#[inline]
fn m34_trans(x: f32, y: f32, z: f32) -> [f32; 12] {
    [1.0, 0.0, 0.0, x, 0.0, 1.0, 0.0, y, 0.0, 0.0, 1.0, z]
}

/// Rotazione locale Y * X * Z con scala opzionale, attorno all'origine.
#[inline]
fn m34_rot_scale(rx: f32, ry: f32, rz: f32, s: f32) -> [f32; 12] {
    let (sx, cx) = rx.sin_cos();
    let (sy, cy) = ry.sin_cos();
    let (sz, cz) = rz.sin_cos();
    // Ry * Rx * Rz
    [
        (cy * cz + sy * sx * sz) * s, (-cy * sz + sy * sx * cz) * s, (sy * cx) * s, 0.0,
        (cx * sz) * s, (cx * cz) * s, (-sx) * s, 0.0,
        (-sy * cz + cy * sx * sz) * s, (sy * sz + cy * sx * cz) * s, (cy * cx) * s, 0.0,
    ]
}

#[inline]
fn m34_point(m: [f32; 12], p: [f32; 3]) -> [f32; 3] {
    [
        m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
        m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
        m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
    ]
}

/// Trasformazione locale centrata su `pivot` (con offset opzionale `off`).
#[inline]
fn local_pivot(pivot: [f32; 3], off: [f32; 3], rx: f32, ry: f32, rz: f32, s: f32) -> [f32; 12] {
    m34_mul(
        m34_mul(m34_trans(pivot[0] + off[0], pivot[1] + off[1], pivot[2] + off[2]), m34_rot_scale(rx, ry, rz, s)),
        m34_trans(-pivot[0], -pivot[1], -pivot[2]),
    )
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
}

impl Rig<'_> {
    fn bone(&mut self, joint: [f32; 3], a: f32, len: f32, w: f32, d: f32, down: bool, color: [f32; 3]) -> [f32; 3] {
        let (sa, ca) = a.sin_cos();
        let dir = if down { -1.0 } else { 1.0 };
        let end = [joint[0], joint[1] + dir * ca * len, joint[2] + dir * sa * len];
        let mid = [joint[0], (joint[1] + end[1]) / 2.0, (joint[2] + end[2]) / 2.0];
        let (s, c) = (self.s, self.c);
        self.mats[self.n] = [
            c * w, 0.0, -s * w, 0.0,
            s * sa * len, ca * len, c * sa * len, 0.0,
            s * ca * d, -sa * d, c * ca * d, 0.0,
            self.x + c * mid[0] + s * mid[2], self.y + mid[1], self.z + c * mid[2] - s * mid[0], 1.0,
        ];
        self.colors[self.n] = color;
        self.n += 1;
        end
    }
}

/// Lampadine della luminaria, una tinta dopo l'altra: miste sul Brinato, al neon sulla Folata, calde sullo Zampognaro.
const HUES: [[[f32; 3]; 4]; 3] = [
    [[1.0, 0.16, 0.12], [0.15, 0.95, 0.30], [1.0, 0.68, 0.18], [0.30, 0.60, 1.0]],
    [[1.25, 0.22, 0.80], [1.15, 0.95, 0.20], [0.20, 1.10, 1.05], [0.75, 0.40, 1.40]],
    [[1.40, 0.72, 0.16], [1.20, 0.25, 0.10], [1.50, 0.95, 0.28], [1.30, 0.52, 0.14]],
];
/// Occhi d'aurora: verdi, viola quando lo Zampognaro chiama.
/// Durata del gesto di lancio di un compagno.
const THROW_SECS: f32 = 0.55;
const EYE_GLOW: [[f32; 3]; 2] = [[0.30, 1.50, 0.80], [1.15, 0.50, 1.70]];

fn noise(a: usize, b: u32) -> f32 {
    let h = (a as u32 * 73 + b * 151 + 17).wrapping_mul(0x9E37_79B1);
    (h >> 16) as f32 / 65536.0
}

pub fn animate(w: &mut World, dt: f32, cam_x: f32, cam_y: f32, cam_z: f32) {
    let an = &mut w.anim;
    let (mut n, mut lights) = (0, 0);
    let mut near = [(f32::MAX, [0.0f32; 4], 0.0f32); SHADOWS];

    // ---- 1. Brinati (skinning GPU, pose in `brinati`) ----
    for b in 0..MAX_ENEMIES {
        let (x, base, z, state, g) = (w.view.x[b], w.view.y[b], w.view.z[b], w.view.state[b], w.view.generation[b]);
        let ek = (w.view.kind[b] as usize).min(2);
        let size = [0.97, 0.96, 0.98][ek] + [0.08, 0.08, 0.05][ek] * noise(b, g);
        let look = brinati::Look { kind: ek, state, generation: g, at: [x, base, z], yaw: w.view.yaw[b], hp: w.view.hp[b], size, seed: noise(b + 40, g) };
        let bones = &mut an.bone_mats[b * foe_data::BONES..][..foe_data::BONES];
        if !brinati::animate(&mut an.foes[b], bones, &look, &w.cfg, &w.map, dt) {
            continue;
        }
        let t = an.foes[b].since;

        // Luci: le lampadine attorno al busto sono la barra della vita e si spengono una alla volta.
        let lit = (look.hp * WRAP as f32).ceil() as usize;
        let called = state == st::CHANT || w.view.buff[b] != 0;
        let boost = if called { 1.5 + 0.35 * (t * 10.0).sin() } else { 1.0 };
        for l in 0..LIGHTS {
            let eye = l >= WRAP;
            let wp = if eye {
                let e = EYES[ek];
                m34_point(bones[2], [if l == WRAP { -e[0] } else { e[0] }, e[1], e[2] - 0.012])
            } else {
                m34_point(bones[1], LAMPS[ek][l])
            };
            let k = if eye { 0.009 } else { 0.019 } * size;
            an.light_mats[lights] = [
                k, 0.0, 0.0, 0.0, 0.0, k, 0.0, 0.0, 0.0, 0.0, k, 0.0,
                wp[0], wp[1], wp[2], 1.0,
            ];
            let hue = if eye { EYE_GLOW[called as usize] } else if l < lit { HUES[ek][l % 4] } else { [0.0; 3] };
            an.light_colors[lights] = hue.map(|c| c * boost);
            lights += 1;
        }

        // Sagome sul vetro
        let weight = if state <= st::CLIMB { 0.2 } else { 1.0 };
        let d = ((x - cam_x).powi(2) + (z - cam_z).powi(2) + (base - cam_y).powi(2) * 4.0) * weight;
        if d > 0.05 && d < near[SHADOWS - 1].0 {
            let hop = match state {
                st::CLIMB => (t * 3.1).min(std::f32::consts::PI).sin() * 0.36,
                st::LUNGE => 0.12,
                _ => 0.0,
            };
            let wide = if matches!(state, st::CHANT | st::WINDUP | st::LUNGE | st::TEAR) || ek == 2 { 1.0 } else { 0.0 };
            near[SHADOWS - 1] = (d, [x, z, hop + BODY_HEIGHT[ek] * size, wide], base);
            let mut k = SHADOWS - 1;
            while k > 0 && near[k].0 < near[k - 1].0 {
                near.swap(k, k - 1);
                k -= 1;
            }
        }
    }

    // ---- 2. Compagni (cubi istanziati) ----
    for i in 0..MAX_PLAYERS {
        let b = MAX_ENEMIES + i;
        let (x, base, z, yaw, state) = (an.px[i], an.py[i], an.pz[i], an.pyaw[i], if an.pshow[i] != 0 { st::CHASE } else { st::FREE });
        let key = if an.pshow[i] == 3 { 1 } else { an.pshow[i] };
        if an.seen[b] != key {
            if an.seen[b] == 0 {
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
        let fallen = key == 2;
        an.low[i] += (if an.pshow[i] == 3 { 1.0 } else { 0.0 } - an.low[i]) * (dt * 12.0).min(1.0);
        let low = if fallen { 0.0 } else { an.low[i] };
        // Il bacino scende, cosce avanti e stinchi indietro: i piedi restano dove sono.
        let (sink, fold) = (0.4 * low, low);
        let bob = (an.stride[b] * 2.0).cos().abs() * 0.03 * pace.min(4.0);
        let (s, c) = yaw.sin_cos();
        let mut rig = Rig { mats: &mut an.mats, colors: &mut an.colors, n, x, y: base + if fallen { -0.66 } else { bob - sink }, z, s, c };
        let stride = (0.25 + pace * 0.13).min(0.95) * (pace / 0.6).min(1.0);
        let pp = an.ppitch[i];
        let (lean, arm_l, arm_r, fore, tilt) = if fallen {
            (0.3, 2.7 + (t * 5.0).sin() * 0.25, 1.2 + pp, 0.1, 0.0)
        } else {
            (-0.05, 1.35 + pp, 1.35 + pp, 0.12, pp * 0.6)
        };
        // Lancio: braccio sinistro su e indietro, poi una frustata in avanti con tutto il busto.
        an.pthrow[i] = (an.pthrow[i] - dt).max(0.0);
        let p = 1.0 - an.pthrow[i] / THROW_SECS;
        let (raise, twist) = if p >= 1.0 || fallen {
            (0.0, 0.0)
        } else if p < 0.25 {
            (1.75 * p / 0.25, 0.5 * p / 0.25)
        } else if p < 0.5 {
            let k = (p - 0.25) / 0.25;
            (1.75 - 2.45 * k, 0.5 - 0.95 * k)
        } else {
            let k = 1.0 - (p - 0.5) / 0.5;
            (-0.7 * k, -0.45 * k)
        };
        let ice = an.pcolor[i];
        let dark = ice.map(|v| v * 0.55);
        let pale = [0.85, 0.66, 0.52];
        for (side, q) in [(-1.0, swing), (1.0, -swing)] {
            let thigh = if fallen { 1.45 } else { q * stride + fold };
            let bend = if fallen { 0.15 } else { (0.15 + ((an.stride[b] * side + 1.2).sin().max(0.0)) * stride * 1.2).min(1.4) + 2.0 * fold };
            let knee = rig.bone([0.1 * side, 0.86, 0.0], thigh, 0.43, 0.15, 0.17, true, dark);
            rig.bone(knee, thigh - bend, 0.44, 0.12, 0.14, true, dark);
        }
        let neck = rig.bone([0.0, 0.84, 0.0], lean, 0.6, 0.4, 0.23, false, ice);
        let head = [0.0, neck[1] + 0.03, neck[2] - 0.02];
        rig.bone(head, lean * 0.3 + tilt, 0.25, 0.2, 0.22, false, pale);
        for (side, a) in [(-1.0, arm_l), (1.0, arm_r)] {
            let elbow = rig.bone([0.25 * side, neck[1] - 0.06, neck[2]], a, 0.3, 0.1, 0.11, true, ice);
            rig.bone(elbow, a + fore, 0.32, 0.085, 0.09, true, ice);
        }
        n = rig.n;

        // Matrici skinning GPU per le 6 skin dei giocatori (11 ossa, fronte verso -Z).
        let (lean_x, twist_y, head_x, arm_lx, arm_rx, el_lx, el_rx, thigh_l, knee_l, thigh_r, knee_r, acc_x, acc_z) = if fallen {
            let wave = (t * 5.0).sin() * 0.22;
            (-0.28, 0.0, 0.18, 2.35 + wave, 1.05 + pp * 0.5, 0.25, 0.35, 1.42, -0.18, 1.38, -0.22, 0.04 * wave, 0.06 * wave)
        } else {
            let breath = (t * 2.2 + i as f32).sin() * 0.015;
            let kl = -((an.stride[b] + 1.2).sin().max(0.0) * stride * 1.1).min(1.2);
            let kr = -((-an.stride[b] + 1.2).sin().max(0.0) * stride * 1.1).min(1.2);
            (-0.04 - breath - 0.05 * (pace / 5.0).min(1.0) - 0.24 * low, swing * 0.06 + twist, pp * 0.65 + 0.2 * low, 1.25 + pp + swing * 0.08 + 0.24 * low + raise, 1.28 + pp - swing * 0.08 + 0.24 * low, 0.35, 0.22, swing * stride * (1.0 - 0.5 * low) + fold, kl - 2.0 * fold, -swing * stride * (1.0 - 0.5 * low) + fold, kr - 2.0 * fold, 0.06 + 0.08 * (pace / 5.0).min(1.0), swing * 0.06)
        };
        let p_root = m34_mul(
            m34_trans(x, base + if fallen { -0.66 } else { bob - sink }, z),
            m34_rot_scale(0.0, yaw, 0.0, 1.0),
        );
        let ppv = &PIVOTS_PLAYER;
        let pm_torso = m34_mul(p_root, local_pivot(ppv[0], [0.0, 0.0, 0.0], lean_x, twist_y, 0.0, 1.0));
        let pm_head = m34_mul(pm_torso, local_pivot(ppv[1], [0.0, 0.0, 0.0], head_x, 0.0, 0.0, 1.0));
        let pm_uarm_l = m34_mul(pm_torso, local_pivot(ppv[2], [0.0, 0.0, 0.0], arm_lx, 0.0, 0.08, 1.0));
        let pm_larm_l = m34_mul(pm_uarm_l, local_pivot(ppv[3], [0.0, 0.0, 0.0], el_lx, 0.0, 0.0, 1.0));
        let pm_uarm_r = m34_mul(pm_torso, local_pivot(ppv[4], [0.0, 0.0, 0.0], arm_rx, 0.0, -0.08, 1.0));
        let pm_larm_r = m34_mul(pm_uarm_r, local_pivot(ppv[5], [0.0, 0.0, 0.0], el_rx, 0.0, 0.0, 1.0));
        let pm_thigh_l = m34_mul(p_root, local_pivot(ppv[6], [0.0, 0.0, 0.0], thigh_l, 0.0, 0.0, 1.0));
        let pm_shin_l = m34_mul(pm_thigh_l, local_pivot(ppv[7], [0.0, 0.0, 0.0], knee_l, 0.0, 0.0, 1.0));
        let pm_thigh_r = m34_mul(p_root, local_pivot(ppv[8], [0.0, 0.0, 0.0], thigh_r, 0.0, 0.0, 1.0));
        let pm_shin_r = m34_mul(pm_thigh_r, local_pivot(ppv[9], [0.0, 0.0, 0.0], knee_r, 0.0, 0.0, 1.0));
        let pm_acc = m34_mul(pm_head, local_pivot(ppv[10], [0.0, 0.0, 0.0], acc_x, 0.0, acc_z, 1.0));
        let po = i * BONES;
        an.pbone_mats[po..po + BONES].copy_from_slice(&[pm_torso, pm_head, pm_uarm_l, pm_larm_l, pm_uarm_r, pm_larm_r, pm_thigh_l, pm_shin_l, pm_thigh_r, pm_shin_r, pm_acc]);

        let d = ((x - cam_x).powi(2) + (z - cam_z).powi(2) + (base - cam_y).powi(2) * 4.0) * 3.0;
        if d > 0.05 && d < near[SHADOWS - 1].0 {
            near[SHADOWS - 1] = (d, [x, z, if fallen { 1.05 } else { 1.74 - 0.5 * low }, if arm_l > 1.6 { 1.0 } else { 0.0 }], base);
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
