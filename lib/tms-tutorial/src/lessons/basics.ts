import type { Lesson } from "../types";
import { goStep, readStep, t, visible } from "./helpers";

/** A short tour of the screen every lesson builds on. */
export const basicsLesson: Lesson = {
  id: "basics",
  module: "basics",
  title: t("TMS Basics", "Asas TMS"),
  summary: t(
    "The daily reminder, the menu, notifications and your profile.",
    "Peringatan harian, menu, notifikasi dan profil anda.",
  ),
  minutes: 5,
  startPath: "/dashboard",
  showDueReminder: true,
  steps: [
    readStep(
      "welcome",
      t("Welcome to TMS", "Selamat datang ke TMS"),
      t(
        "TMS (Task Management System) is where every department records its tasks, meetings and goals. This lesson uses dummy data, so try anything: nothing you do here is saved. The orange frame shows you are in tutorial mode.",
        "TMS (Sistem Pengurusan Tugasan) ialah tempat setiap jabatan merekod tugasan, mesyuarat dan matlamat. Pelajaran ini menggunakan data contoh, jadi cubalah apa sahaja: tiada apa yang anda lakukan di sini disimpan. Bingkai oren menunjukkan anda dalam mod tutorial.",
      ),
    ),
    goStep(
      "due-reminder",
      t("Your daily reminder", "Peringatan harian anda"),
      t(
        "The first time you open TMS each day, it lists your tasks that are overdue or due within 3 days. Press View my tasks to open them.",
        "Kali pertama anda membuka TMS setiap hari, ia menyenaraikan tugasan anda yang lewat atau perlu disiapkan dalam 3 hari. Tekan View my tasks untuk membukanya.",
      ),
      /^\/tasks$/,
      {
        target: [{ selector: '[data-testid="due-task-popup"] a', text: "View my tasks" }],
        page: "/tasks",
        hint: t(
          "If you closed the reminder, use Take me there below.",
          "Jika anda telah menutup peringatan itu, gunakan Bawa saya ke sana di bawah.",
        ),
      },
    ),
    goStep(
      "sidebar-dashboard",
      t("The menu on the left", "Menu di sebelah kiri"),
      t(
        "Every module is in the menu on the left (on a phone, under the ☰ button). Open Task MS Dashboard.",
        "Setiap modul ada dalam menu di sebelah kiri (pada telefon, di bawah butang ☰). Buka Task MS Dashboard.",
      ),
      /^\/dashboard$/,
      { target: '[data-testid="nav-dashboard"]', page: "/dashboard" },
    ),
    {
      id: "read-dashboard",
      title: t("Read the dashboard", "Baca papan pemuka"),
      body: t(
        "The cards at the top count tasks for the filters above them. How many tasks are overdue?",
        "Kad di bahagian atas mengira tugasan mengikut penapis di atasnya. Berapa banyak tugasan yang lewat?",
      ),
      check: {
        kind: "choice",
        options: [t("1", "1"), t("3", "3"), t("8", "8")],
        correct: 1,
        why: t("Look at the red OVERDUE card.", "Lihat kad merah OVERDUE."),
      },
      page: "/dashboard",
      answer: t("3: the OVERDUE card shows 3.", "3: kad OVERDUE menunjukkan 3."),
    },
    {
      id: "open-bell",
      title: t("Notifications", "Notifikasi"),
      body: t(
        "The bell at the top right shows a red count when something new is waiting for you, such as a task assigned to you. Open it.",
        "Loceng di bahagian atas kanan menunjukkan kiraan merah apabila ada perkara baharu untuk anda, contohnya tugasan yang diberikan kepada anda. Bukanya.",
      ),
      check: { kind: "dom", test: () => visible("p", "Notifications") },
      target: 'button[aria-label="Notifications"]',
    },
    {
      id: "mark-read",
      title: t("Mark them as read", "Tandakan sebagai dibaca"),
      body: t(
        "Read the two new notifications, then press Mark all read so the red count clears.",
        "Baca dua notifikasi baharu, kemudian tekan Mark all read supaya kiraan merah hilang.",
      ),
      check: { kind: "request", method: "PATCH", path: /^\/api\/notifications\/read-all$/ },
      target: { selector: "button", text: "Mark all read" },
    },
    readStep(
      "header",
      t("The top bar", "Bar atas"),
      t(
        "Home takes you back to the Lenog portal (do not press it during a lesson). Tutorial opens these lessons any time. The circular arrows refresh the data on screen.",
        "Home membawa anda kembali ke portal Lenog (jangan tekan semasa pelajaran). Tutorial membuka pelajaran ini bila-bila masa. Anak panah bulat menyegarkan data pada skrin.",
      ),
      { target: '[data-testid="link-lenog-home"]' },
    ),
    {
      id: "open-profile-menu",
      title: t("Your profile menu", "Menu profil anda"),
      body: t(
        "Your name at the top right opens your profile menu. Open it.",
        "Nama anda di bahagian atas kanan membuka menu profil anda. Bukanya.",
      ),
      check: {
        kind: "dom",
        test: () => document.querySelector('button[aria-label="User profile menu"][aria-expanded="true"]') !== null,
      },
      target: 'button[aria-label="User profile menu"]',
    },
    goStep(
      "open-profile",
      t("Account details", "Butiran akaun"),
      t(
        "Open Account Details. This is where you check your name, department and photo.",
        "Buka Account Details. Di sini anda menyemak nama, jabatan dan gambar anda.",
      ),
      /^\/settings\/profile$/,
      { target: '[data-testid="nav-account-details"]', page: "/settings/profile" },
    ),
    readStep(
      "wrap-up",
      t("You know your way around", "Anda sudah biasa dengan TMS"),
      t(
        "Next, take the Master List lesson to add and update tasks. Every lesson starts again with fresh dummy data, and you can leave at any time with the × on this card.",
        "Seterusnya, ikuti pelajaran Senarai Induk untuk menambah dan mengemas kini tugasan. Setiap pelajaran bermula semula dengan data contoh baharu, dan anda boleh keluar bila-bila masa dengan × pada kad ini.",
      ),
    ),
  ],
};
