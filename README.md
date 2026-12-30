# BoxPulse

ระบบติดตามสถานะและจัดการทรัพยากรสำหรับ Android TV Box (**TrueID TV Gen 2 / Skyworth `SKWAMX3`**) ที่ถูกดัดแปลงให้ทำงานเป็น **Home Sandbox & Dev Server** ผ่าน Termux (Non-Root) โดยออกแบบตามสถาปัตยกรรม **N-Tier** พร้อมระบบความปลอดภัยแบบ Defense-in-Depth สำหรับเข้าถึงผ่าน **Tailscale / LAN เท่านั้น**

---

## สารบัญ
1. [ที่มาของโปรเจกต์และข้อจำกัดฮาร์ดแวร์](#1-ที่มาของโปรเจกต์และข้อจำกัดฮาร์ดแวร์)
2. [ภาพรวมสถาปัตยกรรมและการทำงาน (N-Tier Architecture)](#2-ภาพรวมสถาปัตยกรรมและการทำงาน-n-tier-architecture)
3. [การตัดสินใจเชิงสถาปัตยกรรม (Engineering Decisions & Rationale)](#3-การตัดสินใจเชิงสถาปัตยกรรม-engineering-decisions--rationale)
4. [เทคโนโลยีที่ใช้ (Tech Stack)](#4-เทคโนโลยีที่ใช้-tech-stack)
5. [ประสิทธิภาพและการประหยัดทรัพยากร (Performance & Resource Optimization)](#5-ประสิทธิภาพและการประหยัดทรัพยากร-performance--resource-optimization)
6. [ปัญหาที่พบจริงและวิธีแก้ไข (Troubleshooting Log)](#6-ปัญหาที่พบจริงและวิธีแก้ไข-troubleshooting-log)
7. [โครงสร้างโปรเจกต์และการติดตั้ง (Setup & Deployment)](#7-โครงสร้างโปรเจกต์และการติดตั้ง-setup--deployment)

---

## 1. ที่มาของโปรเจกต์และข้อจำกัดฮาร์ดแวร์

กล่อง TrueID TV Gen 2 (`SKWAMX3`) มีสเปคฮาร์ดแวร์ที่เพียงพอสำหรับงาน Sandbox / Dev Server ขนาดเล็ก:
* **SoC / CPU:** Amlogic S905X3 (Quad-core ARM Cortex-A55 @ 1.9 GHz)
* **Userspace OS:** Android TV 10 แบบ **32-bit (`armv8l` / `armeabi-v7a`)**
* **RAM:** 2 GB DDR3
* **Storage:** 8 GB eMMC (พื้นที่ว่างใช้งานจริงจำกัด)
* **การเชื่อมต่อ:** Ethernet LAN, Dual-band Wi-Fi, USB 3.0, USB 2.0
* **ข้อจำกัดสำคัญ:** Locked Bootloader (Secure Boot eFuse), ปิดล็อก ADB ในเฟิร์มแวร์, ไม่มีสิทธิ์ Root, และไม่สามารถรัน Proxmox / Docker / `systemd` ได้

เมื่อไม่สามารถใช้ Docker หรือ Container Orchestration อย่าง Portainer ได้ การดูแลระบบหลายโปรเจกต์บน Termux จึงทำได้ยาก **BoxPulse** จึงถูกสร้างขึ้นเพื่อเป็นหน้า Dashboard กลางสำหรับตรวจดู:
* การใช้งาน **CPU %, RAM %, Swap, Storage (Internal & External USB)** และ **Uptime**
* **Temperature (°C)** ของตัวเครื่อง (พร้อม Fallback เมื่อถูก Android SELinux จำกัดสิทธิ์)
* รายการ **PM2 Services**, **Listening TCP Ports**, และ **Running Processes** ใน Termux พร้อมทรัพยากรที่ใช้รายโปรเซส
* รายการ **Installed Packages** ทั้งหมด (`dpkg/pkg`, `npm -g`, `~/.local/bin`) แบบค้นหาได้ทันที

---

## 2. ภาพรวมสถาปัตยกรรมและการทำงาน (N-Tier Architecture)

```mermaid
flowchart LR
    Client["Client Browser (Tailscale / LAN)"] -->|"HTTP + Basic Auth"| IPGuard["Layer 1: IP Allowlist Middleware<br/>(Loopback / RFC1918 LAN / Tailscale CGNAT)"]
    IPGuard -->|"Optional RS256 JWT"| CFGuard["Layer 2: Cloudflare Access Middleware"]
    CFGuard -->|"Timing-Safe Check"| BasicAuth["Layer 3: Basic Auth Middleware"]
    BasicAuth --> Controller["Controller Tier<br/>REST API (/api/v1/*) & Static SPA"]
    Controller --> Service["Service Tier<br/>Caching, CPU Delta, Coalescing"]
    Service --> Repo["Data / Repository Tier<br/>/proc, /sys, df, pm2, ps, ss, dpkg-query"]
```

### ลำดับการทำงานตั้งแต่ Client จนถึง OS
1. **Presentation Tier (`client/` — React + Vite + Tailwind CSS):**
   * ดึงข้อมูลผ่าน `/api/v1/overview` (ค่าเริ่มต้นทุก 3 วินาที) และ `/api/v1/packages`
   * ใช้ **Page Visibility API (`document.hidden` / `visibilitychange`)** ร่วมกับ **`AbortController`**: ทันทีที่ผู้ใช้สลับแท็บ, พับ Browser หรือปิดหน้าจอ จะ **หยุด Polling และยกเลิก Request ที่ค้างอยู่ทันที** เพื่อไม่ให้กล่องทำงานสูญเปล่า และจะดึงข้อมูลใหม่อัตโนมัติทันทีที่กลับมาดูหน้าเว็บ
2. **Security Middleware Tier (`server/middleware/securityMiddleware.js`):**
   * **IP Allowlist (`isAllowedPrivateOrTailscaleIp`):** อนุญาตเฉพาะ Loopback (`127.0.0.0/8`, `::1`), LAN (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), และ Tailscale (`100.64.0.0/10`, `fd7a:115c:a1e0::/48`, `fe80::/10`) หากมาจาก IP สาธารณะภายนอกจะปฏิเสธด้วย `403 Forbidden` ทันที
   * **Cloudflare Access JWT Gate (Optional):** รองรับการตรวจลายเซ็น `RS256` ของ header `Cf-Access-Jwt-Assertion` ผ่าน Cloudflare JWKS (`aud`, `exp`, `kid`) เมื่อเปิด `BOXPULSE_REQUIRE_CF_ACCESS=true`
   * **Basic Auth (`verifyBasicAuth`):** บังคับตรวจ Username/Password ด้วย `crypto.timingSafeEqual` ป้องกัน Timing Attack และเซิร์ฟเวอร์จะ **Fail-Closed** (ไม่ยอมสตาร์ต) หากยังไม่ตั้ง `BOXPULSE_PASS` ใน `.env`
3. **Controller Tier (`server/controllers/monitorController.js`):**
   * ให้บริการ API `/api/v1/health`, `/api/v1/overview`, `/api/v1/packages` และเสิร์ฟไฟล์ Static Build จาก `client/dist/` พร้อม Security Headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`) และป้องกัน Path Traversal
4. **Service Tier (`server/services/monitorService.js`):**
   * รวมศูนย์คำนวณ Delta ของ CPU%, แยก Cache ของรายการ Package (`30s TTL`) และ Coalesce Request ซ้อนของ Overview (`1.5s`) เพื่อลดการ Spawn โปรเซสซ้ำเมื่อเปิดหลายแท็บ
5. **Data / Repository Tier (`server/repositories/systemRepository.js`):**
   * แยกคำสั่งอ่านข้อมูลระบบทั้งหมด (`/proc/stat`, `/proc/meminfo`, `/proc/loadavg`, `/sys/class/thermal`, `df -kP`, `pm2 jlist`, `ps`, `ss`/`netstat`, `dpkg-query`, `npm list`) ออกจาก Business Logic เพื่อให้ง่ายต่อการทำ Mock และ Unit Test

---

## 3. การตัดสินใจเชิงสถาปัตยกรรม (Engineering Decisions & Rationale)

| ประเด็นที่ตัดสินใจ | ทางเลือกที่เลือก | เหตุผลที่ไม่เลือกทางอื่น |
| :--- | :--- | :--- |
| **Backend Zero External Dependencies** | ใช้ Node.js Built-in (`http`, `fs`, `os`, `crypto`, `child_process`) ล้วน | ประหยัดพื้นที่ eMMC 8 GB ของกล่อง ไม่ต้องลง `node_modules` ฝั่ง Server ลดโอกาสพังจากการ Compile Native Addon บน `armv8l` และกิน RAM เพียง ~30–35 MB |
| **Build React บน Mac แล้วเสิร์ฟ Static** | Compile `client/dist/` บน Mac แล้ว Deploy เฉพาะไฟล์ Build ขึ้นกล่อง | การรัน `vite` หรือ `npm install` บนกล่อง RAM 2 GB ช้าและเสี่ยง Out-of-Memory จึงแยก Build-time ออกจาก Runtime |
| **Non-Root Termux Userland แทน Docker/Proxmox** | ใช้ `PM2` + `Nginx` + `Tailscale` (`userspace-networking`) + `cloudflared` | Proxmox VE (แม้รุ่น ARM64) ต้องการ UEFI+ACPI และ `SKWAMX3` ล็อก Bootloader ด้วย Secure Boot eFuse จึงไม่คุ้มเสี่ยง Brick |
| **ไม่เปิด Monitor ออก `stack2p.cloud` สาธารณะ** | จำกัดเข้าถึงเฉพาะ **Tailscale / LAN** + **Basic Auth** (พร้อมรองรับ CF Access เสริม) | หน้า Monitor แสดงข้อมูล Process, Port และ Package ทั้งหมดในเครื่อง หากเปิดสาธารณะเสี่ยงถูกใช้เป็นข้อมูลโจมตี การวิ่งผ่านท่อ WireGuard ของ Tailscale ได้ทั้งการเข้ารหัสและ Zero Public Exposure |
| **Fail-Closed Configuration** | บังคับตั้ง `BOXPULSE_PASS` ใน `.env` ก่อนสตาร์ต | ป้องกันการลืมรัน Server ทิ้งไว้โดยไม่มีรหัสผ่านหรือใช้รหัสเริ่มต้น |

---

## 4. เทคโนโลยีที่ใช้ (Tech Stack)

* **Presentation Tier (Frontend):** React 19, Vite 6, Tailwind CSS v4, Lucide React
* **Application & Security Tier (Backend):** Node.js (Standard Library: `node:http`, `node:crypto`, `node:child_process`, `node:fs`, `node:os`)
* **Runtime & Infra บนกล่อง `SKWAMX3`:**
  * **Termux + `Termux:Boot` + `termux-wake-lock`:** สตาร์ตระบบอัตโนมัติหลังรีบูตและกัน CPU หลับ
  * **PM2:** จัดการ Process Lifecycle (`boxpulse`, `hello-api`, `tunnel`) และ `pm2 resurrect`
  * **Tailscale (Static `arm` 32-bit + `proot`):** Mesh VPN สำหรับ SSH (`:8022`) และ BoxPulse (`:9090`)
  * **Cloudflare Tunnel (`cloudflared`) + Nginx (`:8080`):** เสิร์ฟเว็บโปรเจกต์ภายนอกอย่างปลอดภัยโดยไม่เปิด Port Router

---

## 5. ประสิทธิภาพและการประหยัดทรัพยากร (Performance & Resource Optimization)

1. **Runtime Footprint ต่ำมาก:**
   * Frontend Production Bundle รวมทั้งหมด ~267 KB (~80 KB gzipped)
   * Backend ไม่มี Express/ORM overhead ทำให้ทำงานได้ลื่นบน RAM 2 GB ร่วมกับ Service อื่น
2. **Zero Idle CPU Waste (Page Visibility Pause):**
   * Backend ไม่มี Loop `setInterval` อ่านระบบเองเบื้องหลัง จึงใช้ CPU ~0% เมื่อไม่ได้เปิดหน้า Monitor
   * ฝั่ง React หยุด Polling ทันทีเมื่อแท็บถูกซ่อน และ `monitorService` รีเซ็ตตัวอย่าง CPU เก่าอัตโนมัติหากไม่มีการเรียกนานเกิน `15 วินาที` (`CPU_SAMPLE_STALE_MS`) เพื่อให้ค่าแรกหลังเปิดกลับมาไม่เพี้ยนเป็นค่าเฉลี่ยระยะยาว
3. **Coalescing & Caching:**
   * `/api/v1/overview` มี Request Coalescing `1.5 วินาที` กันการ Spawn คำสั่งระบบซ้ำพร้อมกัน
   * `/api/v1/packages` Cache ไว้ `30 วินาที` (เพราะ `dpkg-query` และ `npm list -g` ใช้เวลานานกว่าตัวชี้วัดทั่วไป) พร้อมปุ่มบังคับโหลดใหม่ (`?refresh=1`)
4. **การใช้พลังงาน:**
   * กล่อง `SKWAMX3` ใช้ไฟจริงในโหมด Idle / Server เบาๆ ราว 3–7 W (อะแดปเตอร์ 12V/1.5A–2A) ค่าไฟเฉลี่ยประมาณ 12–23 บาท/เดือน เมื่อเปิด 24 ชั่วโมง

---

## 6. ปัญหาที่พบจริงและวิธีแก้ไข (Troubleshooting Log)

| ปัญหาที่พบระหว่างพัฒนา | สาเหตุราก (Root Cause) | วิธีแก้ไขในระบบ |
| :--- | :--- | :--- |
| **`/proc/stat` และ `/sys/class/thermal` อ่านไม่ได้ (`EACCES`)** | Android 10 SELinux บล็อกแอป Non-Root (`u0_a*`) ไม่ให้อ่านไฟล์สถิติระบบส่วนกลาง | `monitorService` จับ Exception และสลับคำนวณ CPU จากผลรวม `%CPU` ของโปรเซส Termux (`ps`) พร้อมแสดงสถานะ SELinux ชัดเจนแทนการแสดงค่าหลอก |
| **ไบนารี `arm64` รันไม่ได้บน `SKWAMX3`** | ตัวชิปเป็น ARMv8 64-bit แต่ Android TV 10 รุ่น RAM 2 GB รัน Userspace แบบ **32-bit (`armv8l`)** | เลือกใช้ไบนารีสถาปัตยกรรม `arm` 32-bit (`tailscale_latest_arm.tgz`, `cloudflared-linux-arm`) แทน `arm64` |
| **ไม่มี `/tmp` และ `which` ใน Termux** | โครงสร้าง Termux ไม่มี `/tmp` (ใช้ `$TMPDIR` แทน) และไม่ได้ลง `which` เป็นค่าเริ่มต้น | แตกไฟล์ชั่วคราวใน `$HOME` หรือ `$TMPDIR` และใช้ `command -v` แทน `which` |
| **Go Binary (`tailscaled`) แจ้ง Error หา `/etc/resolv.conf` ไม่เจอ** | Android ใช้ระบบ DNS ภายใน (`dnsproxyd`) ไม่ได้สร้าง `/etc/resolv.conf` | รันผ่าน `proot -b "$PREFIX/etc/resolv.conf:/etc/resolv.conf"` ร่วมกับ `--accept-dns=false` |
| **แอป Tailscale Android TV ไม่ต่อเองหลัง Restart** | Android TV หลายรุ่นซ่อนเมนู `Settings > Network & Internet > VPN > Always-on VPN` | ย้ายมารัน `tailscaled --tun=userspace-networking` ใน Termux ผ่าน `Termux:Boot` พร้อมกำหนด `HOME` และ `PATH` ชัดเจนใน `start-server.sh` |

---

## 7. โครงสร้างโปรเจกต์และการติดตั้ง (Setup & Deployment)

```text
BoxPulse/
├── .env.example
├── package.json
├── client/                         # Presentation Tier (React + Vite + Tailwind)
│   ├── src/
│   │   ├── components/             # KpiGrid, ServicesPanel, StoragePanel, ProcessesPanel, PackagesPanel
│   │   ├── hooks/useBoxPulse.js    # Polling + Page Visibility Pause + AbortController
│   │   ├── services/boxpulseApi.js # REST API Client
│   │   └── utils/format.js
│   └── dist/                       # Production Static Build (สร้างบน Mac)
├── server/                         # Application, Security & Data Tiers (Zero-Dependency Node.js)
│   ├── config/env.js               # โหลด .env และตรวจสอบ Secret
│   ├── middleware/securityMiddleware.js # IP Allowlist + CF Access JWT + Basic Auth
│   ├── controllers/monitorController.js # HTTP Router & Static SPA Serving
│   ├── services/monitorService.js  # Business Logic, CPU Fallback, Caching
│   ├── repositories/systemRepository.js # OS / Termux Data Collectors
│   └── index.js
└── tests/
    └── server.test.js              # Unit & Integration Tests
```

### ขั้นตอน Build และ Test บนเครื่องพัฒนา (Mac)
```bash
# 1. Build React Frontend
npm --prefix client install
npm --prefix client run build

# 2. Run Automated Tests
npm test
```

### ขั้นตอน Deploy ขึ้นกล่อง Android TV (Termux)
```bash
# 1. ส่งเฉพาะไฟล์ที่จำเป็นขึ้นกล่อง (ไม่ส่ง client/node_modules)
ssh -p 8022 <user>@<box-ip> "mkdir -p ~/apps/boxpulse/client"
scp -P 8022 package.json .env.example <user>@<box-ip>:~/apps/boxpulse/
scp -P 8022 -r server <user>@<box-ip>:~/apps/boxpulse/
scp -P 8022 -r client/dist <user>@<box-ip>:~/apps/boxpulse/client/

# 2. ตั้งรหัสผ่านใน .env และเปิดรันผ่าน PM2 บนกล่อง
cd ~/apps/boxpulse
cp .env.example .env
nano .env   # ตั้ง BOXPULSE_PASS ให้แข็งแรง
pm2 start server/index.js --name boxpulse
pm2 save
```

เปิดใช้งานผ่าน **`http://<LAN_IP>:9090`** หรือ **`http://<Tailscale_IP>:9090`**
