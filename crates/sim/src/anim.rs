//! Pose procedurali, solo per il client.
//! - Compagni: skinning GPU a 13 ossa (bacino, petto, testa, braccia con IK a 2 ossa sull'arma, gambe, accessorio, arma in mano).
//! - Brinati (3 categorie): matrici di skinning 3×4 row-major (`bone_mats`, calcolate in `brinati`), più luci e sagome sul vetro.

use crate::foe_data::{EYES, LAMPS};
use crate::*;

const PARTS: usize = 11;
/// Ossa dei compagni (0..11 skinnate al corpo, 12 = matrice mondo dell'arma impugnata).
pub const PLAYER_BONES: usize = 13;
const LIGHTS: usize = 9;
/// Le ultime due sono gli occhi: dicono da che parte guarda, e non si spengono.
const WRAP: usize = LIGHTS - 2;
pub const SHADOWS: usize = 12;

const BODY_HEIGHT: [f32; 3] = [1.76, 1.60, 2.05];

/// Flag compagno ricevuti dallo snapshot (`MATE` in proto.ts).
const MATE_AIM: u32 = 2;
const MATE_RUN: u32 = 4;
const MATE_CROUCH: u32 = 128;

/// Pivot canonici per le 6 skin dei giocatori (DEVONO coincidere con `scripts/skin.ts` / `assets/skin.bin`).
/// Braccia a riposo verticali lungo -Y: spalla (y=1.40) -> gomito (y=1.12, L1=0.28) -> mano (y=0.83, L2=0.29).
const PIVOTS_PLAYER: [[f32; 3]; PLAYER_BONES] = [
    [0.0, 0.90, 0.0],   // 0: pelvis
    [0.0, 1.12, 0.0],   // 1: chest / torso superiore
    [0.0, 1.49, 0.0],   // 2: head
    [-0.21, 1.40, 0.0], // 3: upper arm L
    [-0.21, 1.12, 0.0], // 4: forearm L
    [0.21, 1.40, 0.0],  // 5: upper arm R
    [0.21, 1.12, 0.0],  // 6: forearm R
    [-0.10, 0.88, 0.0], // 7: thigh L
    [-0.10, 0.46, 0.0], // 8: shin L
    [0.10, 0.88, 0.0],  // 9: thigh R
    [0.10, 0.46, 0.0],  // 10: shin R
    [0.0, 1.49, 0.0],   // 11: head accessory (cap / fedora / visor / braids)
    [0.0, 0.0, 0.0],    // 12: weapon mount (world-space 3x4)
];

const ARM_L1: f32 = 0.28;
const ARM_L2: f32 = 0.29;

/// Parametri di impugnatura in terza persona per ciascuna delle 14 armi (`config/armi.json`, 1..=14).
struct WeaponPose {
    scale: f32,
    hip: [f32; 3],   // offset dall'origine spalle (0, 1.37, 0) in posa normale
    aim: [f32; 3],   // offset in mira
    grip_r: [f32; 3], // punto mano destra in coordinate arma
    grip_l: [f32; 3], // punto mano sinistra in coordinate arma
    pistol: bool,
}

fn weapon_pose(wid: u32) -> WeaponPose {
    match wid {
        // La torcia, all'ultimo posto del Gioco delle armi
        player::TORCH => WeaponPose {
            scale: 1.24,
            hip: [0.06, -0.12, -0.37],
            aim: [0.02, -0.04, -0.36],
            grip_r: [0.0, -0.03, 0.028],
            grip_l: [-0.020, -0.04, 0.010],
            pistol: true,
        },
        // 1: Fusibile (pistola)
        1 => WeaponPose {
            scale: 1.24,
            hip: [0.06, -0.03, -0.37],
            aim: [0.02, 0.045, -0.36],
            grip_r: [0.0, -0.122, 0.028],
            grip_l: [-0.020, -0.128, 0.010],
            pistol: true,
        },
        // 2: Schiaccianoci (doppietta)
        2 => WeaponPose {
            scale: 1.12,
            hip: [0.125, -0.035, -0.22],
            aim: [0.08, 0.035, -0.20],
            grip_r: [0.0, -0.112, 0.092],
            grip_l: [-0.01, -0.088, -0.22],
            pistol: false,
        },
        // 3: Abete (carabina)
        3 => WeaponPose {
            scale: 1.08,
            hip: [0.125, -0.035, -0.21],
            aim: [0.08, 0.035, -0.19],
            grip_r: [0.0, -0.115, 0.088],
            grip_l: [-0.01, -0.078, -0.24],
            pistol: false,
        },
        // 4: Sonaglio (mitraglietta)
        4 => WeaponPose {
            scale: 1.14,
            hip: [0.12, -0.035, -0.26],
            aim: [0.075, 0.035, -0.24],
            grip_r: [0.0, -0.118, 0.042],
            grip_l: [-0.01, -0.080, -0.22],
            pistol: false,
        },
        // 5: Trifase (fucile d'assalto)
        5 => WeaponPose {
            scale: 1.12,
            hip: [0.125, -0.03, -0.24],
            aim: [0.08, 0.035, -0.22],
            grip_r: [0.0, -0.125, 0.04],
            grip_l: [-0.01, -0.088, -0.24],
            pistol: false,
        },
        // 6: Rivettatrice (pesante)
        6 => WeaponPose {
            scale: 1.10,
            hip: [0.14, -0.045, -0.27],
            aim: [0.095, 0.02, -0.25],
            grip_r: [0.0, -0.155, 0.018],
            grip_l: [-0.02, -0.118, -0.18],
            pistol: false,
        },
        // 7: Puntale (balestra)
        7 => WeaponPose {
            scale: 1.10,
            hip: [0.125, -0.035, -0.22],
            aim: [0.08, 0.035, -0.20],
            grip_r: [0.0, -0.125, 0.085],
            grip_l: [-0.01, -0.078, -0.22],
            pistol: false,
        },
        // 8: Mezzogiorno (fucile solare)
        8 => WeaponPose {
            scale: 1.12,
            hip: [0.135, -0.035, -0.27],
            aim: [0.09, 0.03, -0.25],
            grip_r: [0.0, -0.150, 0.032],
            grip_l: [-0.01, -0.135, -0.18],
            pistol: false,
        },
        // 9: Eliolancia (lanciarazzi)
        9 => WeaponPose {
            scale: 1.08,
            hip: [0.165, 0.005, -0.24],
            aim: [0.12, 0.055, -0.22],
            grip_r: [0.0, -0.135, 0.035],
            grip_l: [-0.01, -0.110, -0.22],
            pistol: false,
        },
        // 10: Fotone Gamma (pistola energetica)
        10 => WeaponPose {
            scale: 1.24,
            hip: [0.06, -0.03, -0.37],
            aim: [0.02, 0.045, -0.36],
            grip_r: [0.0, -0.122, 0.028],
            grip_l: [-0.020, -0.128, 0.010],
            pistol: true,
        },
        // 11: Eliostato (cecchino solare)
        11 => WeaponPose {
            scale: 1.08,
            hip: [0.125, -0.035, -0.21],
            aim: [0.08, 0.035, -0.19],
            grip_r: [0.0, -0.122, 0.080],
            grip_l: [-0.01, -0.082, -0.24],
            pistol: false,
        },
        // 12: Arco Voltaico (fucile elettrico)
        12 => WeaponPose {
            scale: 1.12,
            hip: [0.125, -0.03, -0.24],
            aim: [0.08, 0.035, -0.22],
            grip_r: [0.0, -0.128, 0.038],
            grip_l: [-0.01, -0.090, -0.23],
            pistol: false,
        },
        // 13: Accumulatore (mitragliatrice rotante)
        13 => WeaponPose {
            scale: 1.08,
            hip: [0.155, -0.095, -0.27],
            aim: [0.115, -0.03, -0.25],
            grip_r: [0.0, -0.142, 0.045],
            grip_l: [-0.02, -0.118, -0.21],
            pistol: false,
        },
        // 14: Tagliabete (motosega)
        14 => WeaponPose {
            scale: 1.08,
            hip: [0.16, -0.125, -0.24],
            aim: [0.11, -0.085, -0.28],
            grip_r: [0.024, -0.115, 0.085],
            grip_l: [-0.072, -0.025, -0.10],
            pistol: false,
        },
        _ => WeaponPose {
            scale: 1.24,
            hip: [0.06, -0.03, -0.37],
            aim: [0.02, 0.045, -0.36],
            grip_r: [0.0, -0.122, 0.028],
            grip_l: [-0.020, -0.128, 0.010],
            pistol: true,
        },
    }
}

#[repr(C)]
pub struct Anim {
    pub mats: [[f32; 16]; (MAX_ENEMIES + MAX_PLAYERS) * PARTS],
    pub colors: [[f32; 3]; (MAX_ENEMIES + MAX_PLAYERS) * PARTS],
    pub parts: u32,
    pub light_mats: [[f32; 16]; MAX_ENEMIES * LIGHTS],
    pub light_colors: [[f32; 3]; MAX_ENEMIES * LIGHTS],
    pub lights: u32,
    /// Matrici skinning 3×4 row-major per osso: 21 ossa × `MAX_ENEMIES` nemici.
    pub bone_mats: [[f32; 12]; MAX_ENEMIES * foe_data::BONES],
    /// Matrici skinning 3×4 row-major per osso: 13 ossa × 6 giocatori (0..11 corpo, 12 arma).
    pub pbone_mats: [[f32; 12]; MAX_PLAYERS * PLAYER_BONES],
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
    /// Arma impugnata (1..=13) e flag di stato (`MATE.*`) scritti da JavaScript.
    pub pweapon: [u32; MAX_PLAYERS],
    pub pflags: [u32; MAX_PLAYERS],
    /// Secondi che restano al gesto del lancio: li mette JavaScript all'arrivo dell'evento.
    pub pthrow: [f32; MAX_PLAYERS],
    last_x: [f32; MAX_ENEMIES + MAX_PLAYERS],
    last_z: [f32; MAX_ENEMIES + MAX_PLAYERS],
    stride: [f32; MAX_ENEMIES + MAX_PLAYERS],
    pace: [f32; MAX_ENEMIES + MAX_PLAYERS],
    seen: [u32; MAX_ENEMIES + MAX_PLAYERS],
    since: [f32; MAX_ENEMIES + MAX_PLAYERS],
    aim_s: [f32; MAX_PLAYERS],
    run_s: [f32; MAX_PLAYERS],
    crouch_s: [f32; MAX_PLAYERS],
    slide_s: [f32; MAX_PLAYERS],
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

#[inline]
fn m34_dir(m: [f32; 12], v: [f32; 3]) -> [f32; 3] {
    [
        m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
        m[4] * v[0] + m[5] * v[1] + m[6] * v[2],
        m[8] * v[0] + m[9] * v[1] + m[10] * v[2],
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

#[inline]
fn v3_add(a: [f32; 3], b: [f32; 3]) -> [f32; 3] { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
#[inline]
fn v3_sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
#[inline]
fn v3_mul(a: [f32; 3], s: f32) -> [f32; 3] { [a[0] * s, a[1] * s, a[2] * s] }
#[inline]
fn v3_dot(a: [f32; 3], b: [f32; 3]) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
#[inline]
fn v3_cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
#[inline]
fn v3_len(a: [f32; 3]) -> f32 { (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt() }
#[inline]
fn v3_norm(a: [f32; 3]) -> [f32; 3] {
    let l = v3_len(a);
    if l > 1e-6 { v3_mul(a, 1.0 / l) } else { [0.0, -1.0, 0.0] }
}

/// Costruisce una matrice di skinning 3×4 da osso verticale a riposo (`p_rest`, lungo `-Y`, fronte `-Z`)
/// verso `(p_world, x_w, y_w, z_w)` dove `y_w` punta lungo l'osso e `z_w` verso l'interno della piega.
#[inline]
fn bone_from_basis(p_rest: [f32; 3], p_world: [f32; 3], x_w: [f32; 3], y_w: [f32; 3], z_w: [f32; 3]) -> [f32; 12] {
    let (r00, r01, r02) = (x_w[0], -y_w[0], -z_w[0]);
    let (r10, r11, r12) = (x_w[1], -y_w[1], -z_w[1]);
    let (r20, r21, r22) = (x_w[2], -y_w[2], -z_w[2]);
    let tx = p_world[0] - (r00 * p_rest[0] + r01 * p_rest[1] + r02 * p_rest[2]);
    let ty = p_world[1] - (r10 * p_rest[0] + r11 * p_rest[1] + r12 * p_rest[2]);
    let tz = p_world[2] - (r20 * p_rest[0] + r21 * p_rest[1] + r22 * p_rest[2]);
    [r00, r01, r02, tx, r10, r11, r12, ty, r20, r21, r22, tz]
}

/// Cinematica inversa analitica a 2 ossa (spalla -> gomito -> mano) con polo gomito.
fn solve_arm_ik(
    s_rest: [f32; 3],
    e_rest: [f32; 3],
    l1: f32,
    l2: f32,
    s_world: [f32; 3],
    target: [f32; 3],
    pole: [f32; 3],
) -> ([f32; 12], [f32; 12]) {
    let diff = v3_sub(target, s_world);
    let dist = v3_len(diff).max(1e-4);
    let d = dist.clamp((l1 - l2).abs() + 0.05, l1 + l2 - 0.006);
    let dir = v3_mul(diff, 1.0 / dist);
    let a = (l1 * l1 - l2 * l2 + d * d) / (2.0 * d);
    let h = (l1 * l1 - a * a).max(0.0).sqrt();
    let p_raw = v3_sub(pole, v3_mul(dir, v3_dot(pole, dir)));
    let p_dir = if v3_len(p_raw) > 1e-4 {
        v3_norm(p_raw)
    } else {
        v3_norm(v3_cross(dir, [0.0, 1.0, 0.0]))
    };
    let e_world = v3_add(v3_add(s_world, v3_mul(dir, a)), v3_mul(p_dir, h));
    let h_world = v3_add(s_world, v3_mul(dir, d));
    let u_w = v3_norm(v3_sub(e_world, s_world));
    let f_w = v3_norm(v3_sub(h_world, e_world));
    let neg_p = v3_mul(p_dir, -1.0);
    let z_u = v3_norm(v3_sub(neg_p, v3_mul(u_w, v3_dot(neg_p, u_w))));
    let x_u = v3_cross(u_w, z_u);
    let z_f = v3_norm(v3_sub(neg_p, v3_mul(f_w, v3_dot(neg_p, f_w))));
    let x_f = v3_cross(f_w, z_f);
    (
        bone_from_basis(s_rest, s_world, x_u, u_w, z_u),
        bone_from_basis(e_rest, e_world, x_f, f_w, z_f),
    )
}

/// Lampadine della luminaria, una tinta dopo l'altra: miste sul Brinato, al neon sulla Folata, calde sullo Zampognaro.
const HUES: [[[f32; 3]; 4]; 3] = [
    [[1.0, 0.16, 0.12], [0.15, 0.95, 0.30], [1.0, 0.68, 0.18], [0.30, 0.60, 1.0]],
    [[1.25, 0.22, 0.80], [1.15, 0.95, 0.20], [0.20, 1.10, 1.05], [0.75, 0.40, 1.40]],
    [[1.40, 0.72, 0.16], [1.20, 0.25, 0.10], [1.50, 0.95, 0.28], [1.30, 0.52, 0.14]],
];
/// Durata del gesto di lancio di un compagno.
const THROW_SECS: f32 = 0.55;
/// Mano sinistra durante il lancio, rispetto alla spalla: carica dietro, frustata in avanti, prosegue in basso.
const THROW_PATH: [(f32, [f32; 3]); 4] = [(0.0, [-0.08, -0.30, -0.30]), (0.28, [-0.14, 0.30, 0.26]), (0.5, [0.05, 0.24, -0.48]), (0.78, [0.16, -0.26, -0.44])];
/// Occhi d'aurora: verdi, viola quando lo Zampognaro chiama.
const EYE_GLOW: [[f32; 3]; 2] = [[0.30, 1.50, 0.80], [1.15, 0.50, 1.70]];

fn noise(a: usize, b: u32) -> f32 {
    let h = (a as u32 * 73 + b * 151 + 17).wrapping_mul(0x9E37_79B1);
    (h >> 16) as f32 / 65536.0
}

pub fn animate(w: &mut World, dt: f32, cam_x: f32, cam_y: f32, cam_z: f32) {
    let an = &mut w.anim;
    let mut lights = 0;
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
            let wide = if matches!(state, st::CHANT | st::WINDUP | st::LUNGE | st::TEAR) || ek == 2 { 1usize } else { 0 };
            let stride = 0.5 + 0.45 * an.foes[b].stride.sin();
            let meta = (ek * 10 + wide) as f32 + stride;
            near[SHADOWS - 1] = (d, [x, z, hop + BODY_HEIGHT[ek] * size, meta], base);
            let mut k = SHADOWS - 1;
            while k > 0 && near[k].0 < near[k - 1].0 {
                near.swap(k, k - 1);
                k -= 1;
            }
        }
    }

    // ---- 2. Compagni (skinning GPU 13 ossa + IK braccia sull'arma impugnata) ----
    for i in 0..MAX_PLAYERS {
        let b = MAX_ENEMIES + i;
        let (x, base, z, yaw, key) = (an.px[i], an.py[i], an.pz[i], an.pyaw[i], an.pshow[i]);
        if an.seen[b] != key {
            if an.seen[b] == 0 {
                (an.last_x[b], an.last_z[b], an.pace[b]) = (x, z, 0.0);
                an.aim_s[i] = 0.0;
                an.run_s[i] = 0.0;
                an.crouch_s[i] = 0.0;
                an.slide_s[i] = 0.0;
            }
            an.seen[b] = key;
            an.since[b] = 0.0;
        }
        if key == 0 {
            continue;
        }
        an.since[b] += dt;
        let walked = (x - an.last_x[b]).hypot(z - an.last_z[b]);
        (an.last_x[b], an.last_z[b]) = (x, z);
        let speed = (walked / dt.max(1e-3)).min(8.0);
        an.pace[b] += (speed - an.pace[b]) * (dt * 10.0).min(1.0);
        an.stride[b] += walked * (3.2 - 0.18 * an.pace[b].min(6.0));

        let (pace, swing, t) = (an.pace[b], an.stride[b].sin(), an.since[b]);
        let fallen = key == 2;
        let fl = an.pflags[i];
        let is_crouch = !fallen && (fl & MATE_CROUCH) != 0;
        let is_slide = is_crouch && (fl & MATE_RUN) != 0;
        let want_aim = if !fallen && (fl & MATE_AIM) != 0 { 1.0 } else { 0.0 };
        let want_run = if !fallen && !is_crouch && (fl & MATE_RUN) != 0 && want_aim < 0.5 && pace > 2.2 { 1.0 } else { 0.0 };
        let want_crouch = if is_crouch { 1.0 } else { 0.0 };
        let want_slide = if is_slide { 1.0 } else { 0.0 };
        an.aim_s[i] += (want_aim - an.aim_s[i]) * (dt * 11.0).min(1.0);
        an.run_s[i] += (want_run - an.run_s[i]) * (dt * 8.0).min(1.0);
        an.crouch_s[i] += (want_crouch - an.crouch_s[i]) * (dt * 12.0).min(1.0);
        an.slide_s[i] += (want_slide - an.slide_s[i]) * (dt * 14.0).min(1.0);
        let aim = an.aim_s[i];
        let run = an.run_s[i];
        let cr = an.crouch_s[i];
        let sl = an.slide_s[i];

        let pace_n = (pace / 4.5).min(1.0);
        let idle = 1.0 - (pace / 0.8).min(1.0);
        let bob = (an.stride[b] * 2.0).cos().abs() * 0.028 * pace.min(4.5) * (1.0 - 0.5 * cr) * (1.0 - sl);
        let stride = (0.24 + pace * 0.125).min(0.92) * (pace / 0.55).min(1.0) * (1.0 - 0.38 * cr) * (1.0 - sl);
        let pp = an.ppitch[i].clamp(-1.3, 1.3);
        let wp = weapon_pose(an.pweapon[i]);

        // Lancio: la sinistra lascia l'arma, carica dietro la spalla e frusta in avanti con tutto il busto.
        an.pthrow[i] = if fallen { 0.0 } else { (an.pthrow[i] - dt).max(0.0) };
        let tp = 1.0 - an.pthrow[i] / THROW_SECS;
        let toss = (tp / 0.14).min((1.0 - tp) / 0.22).clamp(0.0, 1.0);
        let twist = toss * if tp < 0.28 { 0.42 } else { 0.42 - 0.85 * ((tp - 0.28) / 0.22).min(1.0) };

        // Da fermo leggero affondo tattico; da accovacciato bacino abbassato (-0.44 m) con ginocchia piegate; in scivolata affondo basso (-0.58 m).
        let y_off = if fallen { -0.60 } else { bob - 0.018 * idle * (1.0 - cr) - 0.44 * cr - 0.14 * sl };
        let p_root = m34_mul(
            m34_trans(x, base + y_off, z),
            m34_rot_scale(0.0, yaw, 0.0, 1.0),
        );
        let ppv = &PIVOTS_PLAYER;

        // Bacino, petto, testa e gambe
        let (pelvis_rx, pelvis_ry, chest_rx, chest_ry, head_rx, head_ry, thigh_l, knee_l, thigh_r, knee_r, leg_splay, acc_x, acc_z) = if fallen {
            let wave = (t * 4.5).sin() * 0.16;
            (0.06, 0.0, 0.22, -0.14, -0.16 + pp * 0.55, 0.14, 1.46, -0.22, 1.42, -0.28, 0.08, 0.04 * wave, 0.05 * wave)
        } else {
            let breath = (t * 2.1 + i as f32).sin() * 0.012;
            let base_twist = if wp.pistol { -0.18 } else { -0.34 } * (1.0 - 0.30 * run);
            let hip_yaw = swing * 0.08 * stride + idle * (-0.12) * (1.0 - sl) + 0.22 * sl;
            let walk_kl = -((an.stride[b] + 1.15).sin().max(0.0) * stride * 1.15).min(1.25);
            let walk_kr = -((-an.stride[b] + 1.15).sin().max(0.0) * stride * 1.15).min(1.25);
            // Guardia naturale da fermo + flessione ginocchia da accovacciato + gamba tesa avanti in scivolata.
            let stand_tl = swing * stride + idle * 0.12;
            let stand_tr = -swing * stride - idle * 0.13;
            let stand_kl = walk_kl - idle * 0.14;
            let stand_kr = walk_kr - idle * 0.12;
            let crouch_only = (cr - sl).max(0.0);
            let tl = stand_tl * (1.0 - sl) + 0.86 * crouch_only + 1.38 * sl;
            let kl = stand_kl * (1.0 - sl) - 1.42 * crouch_only - 0.22 * sl;
            let tr = stand_tr * (1.0 - sl) + 0.72 * crouch_only + 0.24 * sl;
            let kr = stand_kr * (1.0 - sl) - 1.38 * crouch_only - 1.52 * sl;
            let p_rx = -0.02 * pace_n - 0.10 * crouch_only + 0.42 * sl;
            let c_rx = -0.045 - breath - 0.06 * pace_n - 0.05 * run - 0.18 * crouch_only - 0.10 * sl + pp * 0.24;
            (
                p_rx,
                hip_yaw,
                c_rx,
                base_twist - hip_yaw * 0.6 + twist,
                pp * 0.68 - (p_rx + c_rx - pp * 0.24) * 0.55,
                -(base_twist + hip_yaw * 0.4 + twist),
                tl,
                kl,
                tr,
                kr,
                0.048 * idle + 0.015 + 0.065 * cr,
                0.05 + 0.09 * pace_n + 0.08 * sl,
                swing * 0.07 * pace_n,
            )
        };

        let pm_pelvis = m34_mul(p_root, local_pivot(ppv[0], [0.0, 0.0, 0.0], pelvis_rx, pelvis_ry, 0.0, 1.0));
        let pm_chest = m34_mul(pm_pelvis, local_pivot(ppv[1], [0.0, 0.0, 0.0], chest_rx, chest_ry, 0.0, 1.0));
        let pm_head = m34_mul(pm_chest, local_pivot(ppv[2], [0.0, 0.0, 0.0], head_rx, head_ry, 0.0, 1.0));
        let pm_thigh_l = m34_mul(pm_pelvis, local_pivot(ppv[7], [0.0, 0.0, 0.0], thigh_l, 0.0, -leg_splay, 1.0));
        let pm_shin_l = m34_mul(pm_thigh_l, local_pivot(ppv[8], [0.0, 0.0, 0.0], knee_l, 0.0, leg_splay * 0.6, 1.0));
        let pm_thigh_r = m34_mul(pm_pelvis, local_pivot(ppv[9], [0.0, 0.0, 0.0], thigh_r, 0.0, leg_splay, 1.0));
        let pm_shin_r = m34_mul(pm_thigh_r, local_pivot(ppv[10], [0.0, 0.0, 0.0], knee_r, 0.0, -leg_splay * 0.6, 1.0));
        let pm_acc = m34_mul(pm_head, local_pivot(ppv[11], [0.0, 0.0, 0.0], acc_x, 0.0, acc_z, 1.0));

        // Posizionamento dell'arma impugnata nello spazio mondo (segue sguardo, pitch e mira)
        let (aim_origin, mx, my, mz, w_rx, w_ry) = if fallen {
            (
                [0.04, 1.24, -0.04],
                wp.hip[0] * 0.85,
                wp.hip[1] + 0.02,
                wp.hip[2] - 0.02,
                pp * 0.85,
                0.0,
            )
        } else {
            let sway_x = swing * 0.012 * pace_n * (1.0 - aim * 0.65);
            let sway_y = (an.stride[b] * 2.0).sin() * 0.008 * pace_n * (1.0 - aim * 0.65);
            let mx = wp.hip[0] + (wp.aim[0] - wp.hip[0]) * aim + sway_x - 0.03 * run;
            let my = wp.hip[1] + (wp.aim[1] - wp.hip[1]) * aim + sway_y - 0.045 * run;
            let mz = wp.hip[2] + (wp.aim[2] - wp.hip[2]) * aim + 0.02 * run;
            let w_rx = pp * (1.0 - 0.35 * run) - 0.16 * run;
            let w_ry = if wp.pistol { 0.14 * run } else { 0.28 * run };
            ([0.0, 1.37 - 0.08 * cr - 0.04 * sl, -0.05 * cr], mx, my, mz, w_rx, w_ry)
        };
        let pm_aim = m34_mul(
            m34_mul(p_root, m34_trans(aim_origin[0], aim_origin[1], aim_origin[2])),
            m34_rot_scale(w_rx, w_ry, 0.0, 1.0),
        );
        let pm_weapon = m34_mul(
            m34_mul(pm_aim, m34_trans(mx, my, mz)),
            m34_rot_scale(0.0, 0.0, 0.0, wp.scale),
        );

        // IK a 2 ossa per entrambe le braccia sulle impugnature esatte dell'arma
        let sw_l = m34_point(pm_chest, ppv[3]);
        let sw_r = m34_point(pm_chest, ppv[5]);
        let target_r = m34_point(pm_weapon, wp.grip_r);
        let pole_r = m34_dir(p_root, [0.64, -0.72, 0.28]);
        let pole_l = m34_dir(p_root, [-0.64, -0.72, 0.28]);
        let (pm_uarm_r, pm_larm_r) = solve_arm_ik(ppv[5], ppv[6], ARM_L1, ARM_L2, sw_r, target_r, pole_r);

        let (pm_uarm_l, pm_larm_l) = if fallen && wp.pistol {
            // A terra con pistola: la mano sinistra saluta leggermente verso l'esterno per chiedere aiuto
            let wave = (t * 4.5).sin() * 0.18;
            let pm_u = m34_mul(pm_chest, local_pivot(ppv[3], [0.0, 0.0, 0.0], 1.85 + wave, 0.25, -0.35, 1.0));
            let pm_l = m34_mul(pm_u, local_pivot(ppv[4], [0.0, 0.0, 0.0], 0.45, 0.0, 0.0, 1.0));
            (pm_u, pm_l)
        } else {
            let mut target_l = m34_point(pm_weapon, wp.grip_l);
            if toss > 0.0 {
                let k = THROW_PATH.iter().rposition(|p| tp >= p.0).unwrap_or(0);
                let (a, z) = (THROW_PATH[k], THROW_PATH[(k + 1).min(THROW_PATH.len() - 1)]);
                let f = ((tp - a.0) / (z.0 - a.0).max(1e-3)).clamp(0.0, 1.0);
                let hand = v3_add(sw_l, m34_dir(p_root, v3_add(a.1, v3_mul(v3_sub(z.1, a.1), f))));
                target_l = v3_add(target_l, v3_mul(v3_sub(hand, target_l), toss));
            }
            solve_arm_ik(ppv[3], ppv[4], ARM_L1, ARM_L2, sw_l, target_l, pole_l)
        };

        let po = i * PLAYER_BONES;
        an.pbone_mats[po..po + PLAYER_BONES].copy_from_slice(&[
            pm_pelvis, pm_chest, pm_head,
            pm_uarm_l, pm_larm_l, pm_uarm_r, pm_larm_r,
            pm_thigh_l, pm_shin_l, pm_thigh_r, pm_shin_r,
            pm_acc, pm_weapon,
        ]);

        let d = ((x - cam_x).powi(2) + (z - cam_z).powi(2) + (base - cam_y).powi(2) * 4.0) * 3.0;
        if d > 0.05 && d < near[SHADOWS - 1].0 {
            let sil_h = if fallen { 1.05 } else { 1.76 - 0.54 * cr - 0.12 * sl };
            near[SHADOWS - 1] = (d, [x, z, sil_h, if fallen { 1.0 } else { 0.0 }], base);
            let mut k = SHADOWS - 1;
            while k > 0 && near[k].0 < near[k - 1].0 {
                near.swap(k, k - 1);
                k -= 1;
            }
        }
    }

    an.parts = 0;
    an.lights = lights as u32;
    an.sil_n = near.iter().filter(|s| s.0 < f32::MAX).count() as u32;
    for (k, s) in near.iter().enumerate() {
        an.sil[k] = s.1;
        an.sil_y[k] = s.2;
    }
}
