//! Pose procedurali, solo per il client.
//! - Compagni: cubi istanziati (`mats`, `colors`, `parts`).
//! - Brinati (3 categorie): 11 matrici di skinning 3×4 row-major per nemico (`bone_mats`), più luminarie e sagome sul vetro.

use crate::*;

const PARTS: usize = 11;
const BONES: usize = 11;
const LIGHTS: usize = 9;
/// Le ultime due sono gli occhi: dicono da che parte guarda, e non si spengono.
const WRAP: usize = LIGHTS - 2;
pub const SHADOWS: usize = 12;

/// Pivot canonici estratti da `scripts/brinati.ts` (devono coincidere con `assets/brinati.bin`).
const PIVOTS: [[[f32; 3]; BONES]; 3] = [
    // Brinato
    [
        [0.0, 0.9, 0.0], [0.0, 1.48, 0.0],
        [-0.24, 1.38, 0.0], [-0.26, 1.08, 0.0],
        [0.24, 1.38, 0.0], [0.26, 1.08, 0.0],
        [-0.12, 0.88, 0.0], [-0.12, 0.48, 0.0],
        [0.12, 0.88, 0.0], [0.12, 0.48, 0.0],
        [-0.22, 1.15, -0.14],
    ],
    // Folata
    [
        [0.0, 0.82, 0.0], [0.0, 1.34, -0.04],
        [-0.19, 1.26, 0.0], [-0.21, 0.98, 0.0],
        [0.19, 1.26, 0.0], [0.21, 0.98, 0.0],
        [-0.09, 0.8, 0.0], [-0.09, 0.44, 0.0],
        [0.09, 0.8, 0.0], [0.09, 0.44, 0.0],
        [-0.2, 1.05, -0.14],
    ],
    // Zampognaro
    [
        [0.0, 1.02, 0.0], [0.0, 1.72, 0.0],
        [-0.31, 1.6, 0.0], [-0.34, 1.24, 0.0],
        [0.31, 1.6, 0.0], [0.34, 1.24, 0.0],
        [-0.16, 0.98, 0.0], [-0.16, 0.54, 0.0],
        [0.16, 0.98, 0.0], [0.16, 0.54, 0.0],
        [-0.22, 1.28, -0.22],
    ],
];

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
    /// Matrici skinning 3×4 row-major per osso: 11 ossa × 32 nemici.
    pub bone_mats: [[f32; 12]; MAX_ENEMIES * BONES],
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
    /// 0 nascosto, 1 in piedi, 2 a terra.
    pub pshow: [u32; MAX_PLAYERS],
    pub pcolor: [[f32; 3]; MAX_PLAYERS],
    last_x: [f32; MAX_ENEMIES + MAX_PLAYERS],
    last_z: [f32; MAX_ENEMIES + MAX_PLAYERS],
    stride: [f32; MAX_ENEMIES + MAX_PLAYERS],
    pace: [f32; MAX_ENEMIES + MAX_PLAYERS],
    seen: [u32; MAX_ENEMIES + MAX_PLAYERS],
    since: [f32; MAX_ENEMIES + MAX_PLAYERS],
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

const HUES_BASE: [[f32; 3]; 4] = [[1.0, 0.16, 0.12], [0.15, 0.95, 0.3], [1.0, 0.68, 0.18], [0.3, 0.6, 1.0]];
const HUES_FOLATA: [[f32; 3]; 4] = [[0.35, 0.85, 1.4], [0.85, 1.05, 1.4], [0.18, 0.62, 1.2], [0.5, 0.95, 1.35]];
const HUES_ZAMPO: [[f32; 3]; 4] = [[1.4, 0.72, 0.16], [1.2, 0.25, 0.1], [1.5, 0.95, 0.28], [1.3, 0.52, 0.14]];

fn noise(a: usize, b: u32) -> f32 {
    let h = (a as u32 * 73 + b * 151 + 17).wrapping_mul(0x9E37_79B1);
    (h >> 16) as f32 / 65536.0
}

pub fn animate(w: &mut World, dt: f32, cam_x: f32, cam_y: f32, cam_z: f32) {
    let an = &mut w.anim;
    let (mut n, mut lights) = (0, 0);
    let mut near = [(f32::MAX, [0.0f32; 4], 0.0f32); SHADOWS];

    // ---- 1. Brinati (skinning GPU 11 ossa) ----
    for b in 0..MAX_ENEMIES {
        let (x, base, z, yaw, state, g) = (w.view.x[b], w.view.y[b], w.view.z[b], w.view.yaw[b], w.view.state[b], w.view.generation[b]);
        let key = state | (g << 8);
        if an.seen[b] != key {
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
        let speed = (walked / dt.max(1e-3)).min(10.0);
        an.pace[b] += (speed - an.pace[b]) * (dt * 10.0).min(1.0);
        let ek = (w.view.kind[b] as usize).min(2);
        let buffed = w.view.buff[b] != 0;
        let stride_freq = match ek {
            1 => 4.2,
            2 => 2.5,
            _ => 3.3,
        };
        an.stride[b] += walked * (stride_freq - 0.16 * an.pace[b].min(6.0));
        let (pace, swing, t) = (an.pace[b], an.stride[b].sin(), an.since[b]);
        let size = match ek {
            1 => 0.96 + 0.08 * noise(b, g),
            2 => 0.98 + 0.06 * noise(b, g),
            _ => 0.94 + 0.12 * noise(b, g),
        };
        let hop = if state == st::CLIMB {
            (t * 3.1).min(std::f32::consts::PI).sin() * 0.72
        } else if state == st::LUNGE {
            (t / 0.32).clamp(0.0, 1.0).sin().max(0.0) * 0.38
        } else {
            0.0
        };
        let bob = if matches!(state, st::CHANT | st::LUNGE | st::CLIMB | st::DROP) {
            0.0
        } else {
            (an.stride[b] * 2.0).cos().abs() * match ek { 1 => 0.045, 2 => 0.025, _ => 0.03 } * pace.min(4.5)
        };
        let run = ((pace - 2.0) / 3.0).clamp(0.0, 1.0);
        let stride = (0.24 + pace * 0.14).min(if ek == 1 { 1.1 } else { 0.92 }) * (pace / 0.55).min(1.0);
        let sway = (t * 2.1 + b as f32).sin() * 0.06;

        // Pose angolari (rx = pitch in avanti se negativo, ry = twist, rz = roll/abduzione)
        // Nota: nei nostri modelli il fronte guarda -Z, quindi rx < 0 inclina la testa/busto in avanti (-Z)!
        let (lean_x, mut twist_y, mut sway_z) = (0.0f32, 0.0f32, 0.0f32);
        let (mut head_x, head_y, mut head_z) = (0.0f32, 0.0f32, 0.0f32);
        let (arm_lx, mut arm_lz, mut el_lx) = (0.0f32, 0.0f32, 0.0f32);
        let (arm_rx, mut arm_rz, mut el_rx) = (0.0f32, 0.0f32, 0.0f32);
        let (mut thigh_l, mut knee_l, mut thigh_r, mut knee_r) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
        let mut prop_rx = 0.0f32;
        let mut prop_scale = 1.0f32;

        let (mut lean_x, mut arm_lx, mut arm_rx) = (lean_x, arm_lx, arm_rx);
        let _ = (lean_x, arm_lx, arm_rx);

        match state {
            st::TEAR => {
                let pull = (t * 5.2 + b as f32).sin();
                lean_x = -0.22 - 0.12 * pull;
                arm_lx = 1.35 + 0.42 * pull;
                arm_rx = 1.35 - 0.42 * pull;
                el_lx = 0.35;
                el_rx = 0.35;
                head_x = 0.14;
            }
            st::DROP => {
                lean_x = 0.12;
                arm_lx = 2.1; arm_lz = -0.35;
                arm_rx = 2.1; arm_rz = 0.35;
                thigh_l = 0.5; knee_l = -0.8;
                thigh_r = 0.35; knee_r = -0.6;
            }
            st::CLIMB => {
                lean_x = -0.78;
                arm_lx = 1.6; arm_rx = 1.4;
                el_lx = 0.4; el_rx = 0.4;
                thigh_l = 0.85; knee_l = -0.9;
                thigh_r = 0.4; knee_r = -0.5;
            }
            st::WINDUP => {
                let k = (t / 0.36).min(1.0);
                if ek == 2 {
                    lean_x = 0.16 * k;
                    twist_y = -0.32 * k;
                    arm_lx = 0.75; arm_lz = 0.25; el_lx = 0.7; // regge la zampogna
                    arm_rx = 2.4 * k; arm_rz = 0.35 * k; el_rx = 0.45 * k; // alza il braccio destro per lo slam
                } else {
                    lean_x = 0.14 * k;
                    arm_lx = 0.8 + 1.4 * k; arm_lz = -0.25 * k; el_lx = 0.45;
                    arm_rx = 0.7 + 1.5 * k; arm_rz = 0.25 * k; el_rx = 0.45;
                }
                head_x = 0.1 * k;
            }
            st::RECOVER => {
                let k = (t / 0.18).min(1.0);
                lean_x = -0.42 * (1.0 - 0.5 * k);
                arm_lx = if ek == 2 { 0.75 } else { 2.0 - 1.6 * k };
                arm_rx = 2.2 - 1.9 * k;
                el_lx = 0.3; el_rx = 0.2;
                head_x = -0.14;
            }
            st::LUNGE => {
                // Balzo teso in avanti della Folata
                lean_x = -0.52;
                head_x = 0.28;
                arm_lx = 1.35; arm_lz = -0.22; el_lx = 0.28;
                arm_rx = 1.35; arm_rz = 0.22; el_rx = 0.28;
                thigh_l = -0.5; knee_l = -0.35;
                thigh_r = -0.7; knee_r = -0.5;
            }
            st::CHANT => {
                // Zampognaro che suona: gambe piantate, torso indietro, canne alzate, otre che pulsa
                let pulse = (t * 14.0).sin();
                lean_x = 0.16 + 0.04 * pulse;
                head_x = 0.18 + 0.06 * (t * 3.0).sin();
                sway_z = (t * 2.4).sin() * 0.08;
                arm_lx = 0.95; arm_lz = 0.32; el_lx = 0.95;
                arm_rx = 0.65; arm_rz = -0.35; el_rx = 0.95;
                thigh_l = 0.12; thigh_r = -0.12;
                prop_rx = 0.18 + 0.04 * pulse;
                prop_scale = 1.0 + 0.1 * pulse;
            }
            _ => {
                // Corsa/camminata differenziata per categoria
                match ek {
                    1 => {
                        // Folata: bassa, scattante, braccia protese in avanti-basso
                        lean_x = -0.32 - 0.14 * run;
                        twist_y = swing * 0.2;
                        sway_z = sway * 1.2;
                        head_x = 0.22;
                        arm_lx = 0.65 + swing * 0.36; arm_lz = -0.16; el_lx = 0.7;
                        arm_rx = 0.65 - swing * 0.36; arm_rz = 0.16; el_rx = 0.7;
                    }
                    2 => {
                        // Zampognaro: marcia pesante, braccio sx piegato sull'otre, dx oscillante
                        lean_x = -0.05 - 0.04 * run;
                        twist_y = swing * 0.07;
                        sway_z = swing * 0.05;
                        head_z = -swing * 0.04;
                        arm_lx = 0.85; arm_lz = 0.22; el_lx = 0.95;
                        arm_rx = 0.38 - swing * 0.26; arm_rz = 0.1; el_rx = 0.35;
                    }
                    _ => {
                        // Brinato: postura leggermente curva, braccia protese asimmetriche
                        lean_x = -0.14 - 0.18 * run + sway * 0.5;
                        twist_y = swing * 0.12;
                        sway_z = sway;
                        head_z = sway * 1.1;
                        let up = 0.72 + 0.32 * run;
                        arm_lx = up + 0.12 + swing * 0.28; arm_lz = -0.06; el_lx = 0.42 + 0.16 * run;
                        arm_rx = up - 0.06 - swing * 0.24; arm_rz = 0.06; el_rx = 0.48 + 0.16 * run;
                    }
                }
                thigh_l = swing * stride;
                thigh_r = -swing * stride;
                knee_l = -((an.stride[b] + 1.2).sin().max(0.0) * stride * 1.15).min(1.2);
                knee_r = -((-an.stride[b] + 1.2).sin().max(0.0) * stride * 1.15).min(1.2);
            }
        }

        // Gerarchia world: M_root = T(x, base+hop+bob, z) * Ry(yaw) * S(size)
        let m_root = m34_mul(m34_trans(x, base + hop + bob, z), m34_rot_scale(0.0, yaw, 0.0, size));
        let p = &PIVOTS[ek];

        // NOTA: nei nostri modelli l'asse anteriore è -Z.
        // Per la convenzione destra (Ry * Rx * Rz): Rx positivo porta +Y verso +Z e -Y verso -Z.
        // Quindi per gli arti che pendono (-Y), rx > 0 li porta IN AVANTI (-Z);
        // per il torso/testa che salgono (+Y), rx < 0 li inclina IN AVANTI (-Z).
        let m_torso = m34_mul(m_root, local_pivot(p[0], [0.0, 0.0, 0.0], lean_x, twist_y, sway_z, 1.0));
        let m_head = m34_mul(m_torso, local_pivot(p[1], [0.0, 0.0, 0.0], head_x, head_y, head_z, 1.0));
        let m_uarm_l = m34_mul(m_torso, local_pivot(p[2], [0.0, 0.0, 0.0], arm_lx, 0.0, arm_lz, 1.0));
        let m_larm_l = m34_mul(m_uarm_l, local_pivot(p[3], [0.0, 0.0, 0.0], el_lx, 0.0, 0.0, 1.0));
        let m_uarm_r = m34_mul(m_torso, local_pivot(p[4], [0.0, 0.0, 0.0], arm_rx, 0.0, arm_rz, 1.0));
        let m_larm_r = m34_mul(m_uarm_r, local_pivot(p[5], [0.0, 0.0, 0.0], el_rx, 0.0, 0.0, 1.0));
        let m_thigh_l = m34_mul(m_root, local_pivot(p[6], [0.0, 0.0, 0.0], thigh_l, 0.0, 0.0, 1.0));
        let m_shin_l = m34_mul(m_thigh_l, local_pivot(p[7], [0.0, 0.0, 0.0], knee_l, 0.0, 0.0, 1.0));
        let m_thigh_r = m34_mul(m_root, local_pivot(p[8], [0.0, 0.0, 0.0], thigh_r, 0.0, 0.0, 1.0));
        let m_shin_r = m34_mul(m_thigh_r, local_pivot(p[9], [0.0, 0.0, 0.0], knee_r, 0.0, 0.0, 1.0));
        let m_prop = m34_mul(m_torso, local_pivot(p[10], [0.0, 0.0, 0.0], prop_rx, 0.0, 0.0, prop_scale));

        let bones = [m_torso, m_head, m_uarm_l, m_larm_l, m_uarm_r, m_larm_r, m_thigh_l, m_shin_l, m_thigh_r, m_shin_r, m_prop];
        let o = b * BONES;
        an.bone_mats[o..o + BONES].copy_from_slice(&bones);

        // Luminarie: sono la barra della vita e si spengono un pezzo alla volta.
        let lit = (w.view.hp[b] * WRAP as f32).ceil() as usize;
        let palette = match ek {
            1 => HUES_FOLATA,
            2 => HUES_ZAMPO,
            _ => HUES_BASE,
        };
        let eye_color = match ek {
            1 => [0.7, 1.25, 1.65],
            2 => [1.5, 0.72, 0.18],
            _ => [0.45, 0.95, 1.35],
        };
        let boost = if state == st::CHANT {
            1.65 + 0.35 * (t * 10.0).sin()
        } else if buffed {
            1.35 + 0.35 * (t * 10.0).sin()
        } else {
            1.0
        };
        let rad_torso = match ek { 1 => 0.16, 2 => 0.26, _ => 0.21 };
        let (eye_x, eye_y, eye_z) = match ek {
            1 => (0.036, 1.48, -0.195),
            2 => (0.048, 1.89, -0.165),
            _ => (0.042, 1.635, -0.142),
        };
        for l in 0..LIGHTS {
            let eye = l >= WRAP;
            let f = (l as f32 / (WRAP - 1) as f32).min(1.0);
            let a = f * 7.5 + b as f32;
            let (sa, ca) = a.sin_cos();
            let wp = if eye {
                let ex = if l == WRAP { -eye_x } else { eye_x };
                m34_point(m_head, [ex, eye_y, eye_z])
            } else if ek == 2 && l >= 4 {
                // Ultime luminarie sulle canne della zampogna
                m34_point(m_prop, [-0.28 + (l - 4) as f32 * 0.08, p[10][1] + 0.42 + (l - 4) as f32 * 0.06, p[10][2] + 0.2])
            } else {
                m34_point(m_torso, [ca * rad_torso, p[0][1] + 0.12 + f * 0.44, sa * (rad_torso * 0.78)])
            };
            let k = if eye { 0.017 } else { 0.026 + if ek == 2 { 0.006 } else { 0.0 } } * size;
            an.light_mats[lights] = [
                k, 0.0, 0.0, 0.0, 0.0, k, 0.0, 0.0, 0.0, 0.0, k, 0.0,
                wp[0], wp[1], wp[2], 1.0,
            ];
            let col = if eye {
                eye_color
            } else if l < lit {
                let c0 = palette[(l + b) % 4];
                [c0[0] * boost, c0[1] * boost, c0[2] * boost]
            } else {
                [0.0; 3]
            };
            an.light_colors[lights] = col;
            lights += 1;
        }

        // Sagome sul vetro
        let weight = if state <= st::CLIMB { 0.2 } else { 1.0 };
        let d = ((x - cam_x).powi(2) + (z - cam_z).powi(2) + (base - cam_y).powi(2) * 4.0) * weight;
        if d > 0.05 && d < near[SHADOWS - 1].0 {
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
        let key = an.pshow[i];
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
        let fallen = an.pshow[i] == 2;
        let bob = (an.stride[b] * 2.0).cos().abs() * 0.03 * pace.min(4.0);
        let (s, c) = yaw.sin_cos();
        let mut rig = Rig { mats: &mut an.mats, colors: &mut an.colors, n, x, y: base + if fallen { -0.66 } else { bob }, z, s, c };
        let stride = (0.25 + pace * 0.13).min(0.95) * (pace / 0.6).min(1.0);
        let pp = an.ppitch[i];
        let (lean, arm_l, arm_r, fore, tilt) = if fallen {
            (0.3, 2.7 + (t * 5.0).sin() * 0.25, 1.2 + pp, 0.1, 0.0)
        } else {
            (-0.05, 1.35 + pp, 1.35 + pp, 0.12, pp * 0.6)
        };
        let ice = an.pcolor[i];
        let dark = ice.map(|v| v * 0.55);
        let pale = [0.85, 0.66, 0.52];
        for (side, q) in [(-1.0, swing), (1.0, -swing)] {
            let thigh = if fallen { 1.45 } else { q * stride };
            let bend = if fallen { 0.15 } else { (0.15 + ((an.stride[b] * side + 1.2).sin().max(0.0)) * stride * 1.2).min(1.4) };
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
            (-0.04 - breath - 0.05 * (pace / 5.0).min(1.0), swing * 0.06, pp * 0.65, 1.25 + pp + swing * 0.08, 1.28 + pp - swing * 0.08, 0.35, 0.22, swing * stride, kl, -swing * stride, kr, 0.06 + 0.08 * (pace / 5.0).min(1.0), swing * 0.06)
        };
        let p_root = m34_mul(
            m34_trans(x, base + if fallen { -0.66 } else { bob }, z),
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
            near[SHADOWS - 1] = (d, [x, z, if fallen { 1.05 } else { 1.74 }, if arm_l > 1.6 { 1.0 } else { 0.0 }], base);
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
