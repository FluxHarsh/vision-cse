export interface VisionEvent {
  id: string
  galleryKey: 'codecrux2' | 'webwizards' | 'codecrux1' | 'maffick'
  title: string
  kind: 'upcoming' | 'completed'
  type: string
  status: string
  statusClass: 'status-open' | 'status-soon' | 'status-fast'
  date: string
  time: string
  venue: string
  desc: string
  tags: string[]
  note: string
}

export interface GalleryPhoto {
  id: string
  event: 'codecrux2' | 'webwizards' | 'codecrux1' | 'maffick' | 'vision-party' | 'recruitment-2026'
  eventLabel: string
  date: string
  title: string
  /** Set a real path (e.g. "/photos/...") to display the photo */
  src: string
  /** Whether this photo appears in the main /gallery page (default: true).
   * Event-specific pages (/events/:id/gallery) always show ALL photos for that event. */
  showInGeneral?: boolean
  /** Use 'contain' for posters so titles/logos are never cropped. */
  fit?: 'cover' | 'contain'
}

export interface TeamMember {
  initials: string
  name: string
  year: '4th Year' | '3rd Year'
  batch: string
  role?: string
  placement?: string
  /** Full-time CTC / package (e.g. "24 LPA"). Displayed on Team page when provided. */
  placementPackage?: string
  intern?: string
  /** Monthly internship stipend (e.g. "₹1.25L / mo"). Displayed on Team page when provided. */
  internStipend?: string
  achievements?: string
  /** Optional photo path (e.g. "/photos/team/aryan-saxena.jpg") — falls back to initials until added */
  photo?: string
  photoPosition?: string
}

export const EVENTS: VisionEvent[] = [
  {
    id: 'WEBWIZ-2027',
    galleryKey: 'webwizards',
    title: 'WebVision — Web Development Workshop',
    kind: 'upcoming',
    type: 'WORKSHOP · UPCOMING',
    status: 'UPCOMING · JAN 30–31',
    statusClass: 'status-open',
    date: '30–31 January, 2027',
    time: '10:00 AM IST',
    venue: 'Auditorium, MANIT Bhopal',
    desc: 'Workshop to master the fundamentals of Web Development, covering HTML, CSS, JavaScript, and backend basics to build responsive websites and enhance real-world development skills.',
    tags: ['HTML & CSS', 'JavaScript', 'Backend Basics', 'Hands-On'],
    note: 'Previous edition powered by Coding Thinkers',
  },
  {
    id: 'WEBWIZARDS-2026',
    galleryKey: 'webwizards',
    title: 'WebVision — 2-Day Web Development Workshop',
    kind: 'completed',
    type: 'WORKSHOP · COMPLETED',
    status: 'COMPLETED · FEB 21–22',
    statusClass: 'status-soon',
    date: '21–22 February, 2026',
    time: '2-Day Workshop',
    venue: 'Auditorium, MANIT Bhopal',
    desc: 'Two-day hands-on Web Development workshop covering HTML, CSS, JavaScript, and backend fundamentals to build responsive real-world web applications.',
    tags: ['HTML & CSS', 'JavaScript', 'Backend Basics', 'Hands-On'],
    note: 'Click below to view event photos & highlights',
  },
  {
    id: 'CODECRUX-2',
    galleryKey: 'codecrux2',
    title: 'CodeCrux 2.0 — CP & DSA Workshop',
    kind: 'completed',
    type: 'WORKSHOP · COMPLETED',
    status: 'COMPLETED · OCT 10–11',
    statusClass: 'status-soon',
    date: '10–11 October, 2026',
    time: '2-Day Flagship',
    venue: 'Auditorium, MANIT Bhopal',
    desc: 'Workshop to master the fundamentals of Competitive Programming and Data Structures & Algorithms, enhancing problem-solving skills and coding proficiency for beginners and enthusiasts.',
    tags: ['CP', 'DSA', 'Problem Solving', 'Live Coding'],
    note: 'Click below to view event photos & highlights',
  },
  {
    id: 'MAFFICK-2026',
    galleryKey: 'maffick',
    title: 'Maffick — Tech & Gaming Arena',
    kind: 'completed',
    type: 'FEST EVENT · COMPLETED',
    status: 'COMPLETED · JAN 23–24',
    statusClass: 'status-soon',
    date: '23–24 January, 2026',
    time: '10:00 AM Onwards',
    venue: 'LRC, MANIT Bhopal',
    desc: 'Vision CSE flagship Maffick showcase featuring Binary Bets (team quiz betting), Prompt Heist (AI challenge), Console Clash (gaming arena), and live bot arena action.',
    tags: ['Binary Bets', 'Prompt Heist', 'Console Clash', 'Maffick'],
    note: 'Click below to view posters & event highlights',
  },
  {
    id: 'CODECRUX-1',
    galleryKey: 'codecrux1',
    title: 'CodeCrux — First Edition',
    kind: 'completed',
    type: 'WORKSHOP · COMPLETED',
    status: 'COMPLETED · OCT 11–12',
    statusClass: 'status-soon',
    date: '11–12 October, 2025',
    time: '2-Day Edition',
    venue: 'Auditorium, MANIT Bhopal',
    desc: 'Our inaugural CP & DSA workshop introducing MANIT Bhopal students to competitive programming foundations, algorithmic thinking, and live problem-solving practice.',
    tags: ['CP', 'DSA', 'Foundations', '2025 Edition'],
    note: 'Click below to view event photos & highlights',
  },
]

/* Curated Vision CSE photos (WebP) stored in frontend/public/photos/.
   - `showInGeneral: true` → appears in /gallery (General Gallery)
   - Event pages (/events/:id/gallery) always show ALL photos for that event */
export const GALLERY_PHOTOS: GalleryPhoto[] = [
  // ==================== CODECRUX 2.0 (Event Gallery + General Gallery) ====================
  { id: 'cc2-1', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: '2nd & 3rd Year', src: '/photos/events/codecrux2/codecrux2-2nd-3rd-year.webp', showInGeneral: true },
  { id: 'cc2-2', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: 'Debug Your Thoughts Board', src: '/photos/events/codecrux2/codecrux2-debug-thoughts.webp', showInGeneral: false },
  { id: 'cc2-3', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: 'Live Coding Session in Auditorium', src: '/photos/events/codecrux2/codecrux2-auditorium-session.webp', showInGeneral: true },
  { id: 'cc2-4', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: '4th Year Senior Guidance Session', src: '/photos/events/codecrux2/codecrux2-4th-year-guidance.webp', showInGeneral: true },
  { id: 'cc2-5', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: 'CodeCrux 2.0 Stage Setup', src: '/photos/events/codecrux2/codecrux2-stage-decor.webp', showInGeneral: false },
  { id: 'cc2-6', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: 'CodeCrux 2.0 Team & Full Crowd', src: '/photos/events/codecrux2/codecrux2-full-crowd.webp', showInGeneral: true },

  // ==================== CODECRUX 1.0 (All 5 unique auditorium photos; 3 highlights in /gallery) ====================
  { id: 'cc1-1', event: 'codecrux1', eventLabel: 'CodeCrux 1.0', date: '11–12 Oct 2025', title: 'Vision CSE Team & Full Auditorium', src: '/photos/events/codecrux1/codecrux1-team-auditorium.webp', showInGeneral: true },
  { id: 'cc1-2', event: 'codecrux1', eventLabel: 'CodeCrux 1.0', date: '11–12 Oct 2025', title: 'Live CP & DSA Coding Session', src: '/photos/events/codecrux1/codecrux1-coding-session.webp', showInGeneral: true },
  { id: 'cc1-3', event: 'codecrux1', eventLabel: 'CodeCrux 1.0', date: '11–12 Oct 2025', title: 'Packed Auditorium Crowd', src: '/photos/events/codecrux1/codecrux1-packed-hall.webp', showInGeneral: true },
  { id: 'cc1-4', event: 'codecrux1', eventLabel: 'CodeCrux 1.0', date: '11–12 Oct 2025', title: 'Hands-On Problem Solving Rows', src: '/photos/events/codecrux1/codecrux1-laptop-rows.webp', showInGeneral: false },
  { id: 'cc1-5', event: 'codecrux1', eventLabel: 'CodeCrux 1.0', date: '11–12 Oct 2025', title: 'Stage & Projector Session', src: '/photos/events/codecrux1/codecrux1-stage-angle.webp', showInGeneral: false },

  // ==================== WEBVISION FEB 2026 (All 6 unique photos; 3 highlights in /gallery) ====================
  { id: 'wv-1', event: 'webwizards', eventLabel: 'WebVision', date: '21–22 Feb 2026', title: 'Participants & Team on Stage', src: '/photos/events/webvision/webvision-stage-group.webp', showInGeneral: true },
  { id: 'wv-2', event: 'webwizards', eventLabel: 'WebVision', date: '21–22 Feb 2026', title: 'Live Web Dev Demo Session', src: '/photos/events/webvision/webvision-live-demo.webp', showInGeneral: true },
  { id: 'wv-3', event: 'webwizards', eventLabel: 'WebVision', date: '21–22 Feb 2026', title: 'Hands-On Frontend Build', src: '/photos/events/webvision/webvision-hands-on.webp', showInGeneral: true },
  { id: 'wv-4', event: 'webwizards', eventLabel: 'WebVision', date: '21–22 Feb 2026', title: 'Drop Your Thoughts Board', src: '/photos/events/webvision/webvision-thoughts-board.webp', showInGeneral: false },
  { id: 'wv-5', event: 'webwizards', eventLabel: 'WebVision', date: '21–22 Feb 2026', title: 'Auditorium Walkthrough View', src: '/photos/events/webvision/webvision-projector-view.webp', showInGeneral: false },
  { id: 'wv-6', event: 'webwizards', eventLabel: 'WebVision', date: '21–22 Feb 2026', title: 'Full Workshop Hall', src: '/photos/events/webvision/webvision-auditorium-wide.webp', showInGeneral: false },

  // ==================== MAFFICK 2026 (All 6 unique items; 1 highlight in /gallery) ====================
  { id: 'mf-1', event: 'maffick', eventLabel: 'Maffick', date: '23–24 Jan 2026 · LRC MANIT', title: 'Binary Bets — Quiz Betting', src: '/photos/events/maffick/maffick-binary-bets.webp', showInGeneral: false, fit: 'contain' },
  { id: 'mf-2', event: 'maffick', eventLabel: 'Maffick', date: '23–24 Jan 2026 · LRC MANIT', title: 'Prompt Heist — AI Challenge', src: '/photos/events/maffick/maffick-prompt-heist.webp', showInGeneral: false, fit: 'contain' },
  { id: 'mf-3', event: 'maffick', eventLabel: 'Maffick', date: '23–24 Jan 2026 · LRC MANIT', title: 'Console Clash — Gaming Arena', src: '/photos/events/maffick/maffick-console-clash.webp', showInGeneral: false, fit: 'contain' },
  { id: 'mf-4', event: 'maffick', eventLabel: 'Maffick', date: '23–24 Jan 2026 · LRC MANIT', title: 'Live Bot Arena Crowd', src: '/photos/events/maffick/maffick-bot-arena.webp', showInGeneral: true, fit: 'cover' },
  { id: 'mf-5', event: 'maffick', eventLabel: 'Maffick', date: '23–24 Jan 2026 · LRC MANIT', title: 'Console Gaming Desk', src: '/photos/events/maffick/maffick-gaming-desk.webp', showInGeneral: false, fit: 'cover' },
  { id: 'mf-6', event: 'maffick', eventLabel: 'Maffick', date: '23–24 Jan 2026 · LRC MANIT', title: 'LRC Arena Setup', src: '/photos/events/maffick/maffick-venue-setup.webp', showInGeneral: false, fit: 'cover' },

  // ==================== VISION PARTY (Selected photos in General Gallery) ====================
  { id: 'vp-1', event: 'vision-party', eventLabel: 'Vision Party', date: 'Vision CSE', title: '3rd & 4th Year', src: '/photos/gallery/vision-party/vision-party-seated-night.webp', showInGeneral: true },
  { id: 'vp-2', event: 'vision-party', eventLabel: 'Vision Party', date: 'Vision CSE', title: '4th Year', src: '/photos/gallery/vision-party/vision-party-standing-team.webp', showInGeneral: true },
  { id: 'vp-3', event: 'vision-party', eventLabel: 'Vision Party', date: 'Vision CSE', title: 'Farewell Party · Pass-out & 4th Year', src: '/photos/gallery/vision-party/vision-party-4th-year-lawn.webp', showInGeneral: true },
  { id: 'vp-4', event: 'vision-party', eventLabel: 'Vision Party', date: 'Vision CSE', title: '2nd & 3rd Year', src: '/photos/gallery/vision-party/vision-party-2nd-3rd-year.webp', showInGeneral: true },
  { id: 'vp-5', event: 'vision-party', eventLabel: 'Vision Party', date: 'Vision CSE', title: '3rd Year', src: '/photos/gallery/vision-party/vision-party-3rd-year.webp', showInGeneral: true },

  // ==================== RECRUITMENT 2026 (General Gallery) ====================
  { id: 'rec26-1', event: 'recruitment-2026', eventLabel: 'Recruitment 2026', date: '2026', title: '3rd & 4th Year', src: '/photos/gallery/recruitment-2026/recruitment-2026-team.webp', showInGeneral: true },
]

/* Active Vision CSE roster — ordered strictly: 4th Year (Batch '27) then 3rd Year (Batch '28).
   Member photos are stored in frontend/public/photos/team/. */
export const TEAM: TeamMember[] = [
  // ==================== 4TH YEAR · BATCH OF 2027 ====================
  { initials: 'AS', name: 'Aryan Saxena', year: '4th Year', batch: "CSE '27", placement: 'Pocket FM', placementPackage: '25 LPA', intern: 'Pocket FM', internStipend: '₹75K / mo', photo: '/photos/team/aryan-saxena.webp', photoPosition: '50% 62%' },
  { initials: 'SP', name: 'Shreyas Patil', year: '4th Year', batch: "CSE '27", placement: 'Qualcomm', placementPackage: '34 LPA', intern: 'Microsoft', internStipend: '₹1.25L / mo', photo: '/photos/team/shreyas-patil.webp', photoPosition: '60% 42%' },
  { initials: 'PS', name: 'Prakhar Sharma', year: '4th Year', batch: "CSE '27", placement: 'HSBC', placementPackage: '16 LPA', intern: 'HSBC', internStipend: '₹50K / mo', photo: '/photos/team/prakhar-sharma.webp', photoPosition: '46% 46%' },
  { initials: 'GS', name: 'Gaurav Shukla', year: '4th Year', batch: "CSE '27", placement: 'Amazon', placementPackage: '50 LPA', photo: '/photos/team/gaurav-shukla.webp', photoPosition: '50% 35%' },
  { initials: 'DP', name: 'Dhruv Singh Parihar', year: '4th Year', batch: "CSE '27", placement: 'Texas Instruments', placementPackage: '46.7 LPA', intern: 'Amazon', internStipend: '₹1.45L / mo', photo: '/photos/team/dhruv-singh-parihar.webp', photoPosition: '45% 48%' },
  { initials: 'JP', name: 'Jatin Patidar', year: '4th Year', batch: "CSE '27", placement: 'PayPal', placementPackage: '44 LPA', intern: 'PayPal', internStipend: '₹1L / mo', photo: '/photos/team/jatin-patidar.webp', photoPosition: '50% 32%' },
  { initials: 'SJ', name: 'Shravan Joshi', year: '4th Year', batch: "CSE '27", placement: 'Visa Inc.', placementPackage: '35 LPA', intern: 'Visa Inc.', internStipend: '₹90K / mo', photo: '/photos/team/shravan-joshi.webp', photoPosition: '48% 36%' },
  { initials: 'KV', name: 'Krishna Verma', year: '4th Year', batch: "CSE '27", placement: 'Visa Inc.', placementPackage: '35 LPA', intern: 'Visa Inc.', internStipend: '₹90K / mo', photo: '/photos/team/krishna-verma.webp', photoPosition: '50% 25%' },
  { initials: 'MA', name: 'Muskan Agrawal', year: '4th Year', batch: "CSE '27", placement: 'Myntra', placementPackage: '30 LPA', photo: '/photos/team/muskan-agrawal.webp', photoPosition: '48% 36%' },
  { initials: 'NN', name: 'Nistha Nayak', year: '4th Year', batch: "CSE '27", placement: 'Pocket FM', placementPackage: '25 LPA', photo: '/photos/team/nistha-nayak.webp', photoPosition: '50% 22%' },
  { initials: 'AT', name: 'Ansh Tripathi', year: '4th Year', batch: "CSE '27", placement: 'HSBC', placementPackage: '16 LPA', intern: 'Goldman Sachs', internStipend: '₹1.64L / mo', photo: '/photos/team/ansh-tripathi.webp', photoPosition: '50% 26%' },
  { initials: 'DS', name: 'Disha Singla', year: '4th Year', batch: "CSE '27", placement: 'Mastercard', placementPackage: '16 LPA', intern: 'Mastercard', internStipend: '₹40K / mo', photo: '/photos/team/disha-singla.webp', photoPosition: '50% 52%' },
  { initials: 'SV', name: 'Satyam Vatsal', year: '4th Year', batch: "CSE '27", placement: 'HSBC', placementPackage: '15 LPA', intern: 'HSBC', internStipend: '₹50K / mo', photo: '/photos/team/satyam-vatsal.webp', photoPosition: '50% 34%' },
  { initials: 'AK', name: 'Aakrisht Singh', year: '4th Year', batch: "CSE '27", placement: 'IndusInd Bank', placementPackage: '14 LPA', intern: 'Texas Instruments', internStipend: '₹75K / mo', photo: '/photos/team/aakrisht-singh.webp', photoPosition: '50% 26%' },
  { initials: 'AD', name: 'Aditya Dube', year: '4th Year', batch: "CSE '27", placement: 'IndusInd Bank', placementPackage: '14 LPA', photo: '/photos/team/aditya-dube.webp', photoPosition: '50% 28%' },
  { initials: 'AP', name: 'Aditya Patel', year: '4th Year', batch: "CSE '27", placement: 'Accenture', placementPackage: '13.6 LPA', photo: '/photos/team/aditya-patel.webp', photoPosition: '50% 24%' },
  { initials: 'HN', name: 'Hashmat Nizami', year: '4th Year', batch: "CSE '27", placement: 'Toshiba', placementPackage: '13 LPA', intern: 'Toshiba', internStipend: '₹45K / mo', photo: '/photos/team/hashmat-nizami.webp', photoPosition: '50% 22%' },
  { initials: 'TG', name: 'Tarun Gupta', year: '4th Year', batch: "MDS '27", placement: 'Amazon', placementPackage: '50 LPA', intern: 'Amazon', internStipend: '₹1.3L / mo', photo: '/photos/team/tarun-gupta.webp', photoPosition: '50% 26%' },

  // ==================== 3RD YEAR · BATCH OF 2028 ====================
  { initials: 'MS', name: 'Mohit Kumar Sahu', year: '3rd Year', batch: "CSE '28", role: 'Co-Coordinator (Admin)', achievements: 'Highest SGPA (9.82) in 4th Sem CSE · Codeforces 1310 · LeetCode 1794', photo: '/photos/team/mohit-kumar-sahu.webp', photoPosition: '50% 38%' },
  { initials: 'AM', name: 'Amol Sharma', year: '3rd Year', batch: "CSE '28", role: 'Co-Coordinator (Event)', photo: '/photos/team/amol-sharma.webp', photoPosition: '50% 34%' },
  { initials: 'SG', name: 'Suyash Gupta', year: '3rd Year', batch: "CSE '28", role: 'Treasurer', photo: '/photos/team/suyash-gupta.webp', photoPosition: '50% 26%' },
  { initials: 'KG', name: 'Krishna Gupta', year: '3rd Year', batch: "CSE '28", role: 'Technical Head', intern: 'Schrödinger', internStipend: '₹1.5L / mo', photo: '/photos/team/krishna-gupta.webp', photoPosition: '48% 36%' },
  { initials: 'AP', name: 'Aditya Patil', year: '3rd Year', batch: "CSE '28", role: 'Sponsorship Head', photo: '/photos/team/aditya-patil.webp', photoPosition: '50% 48%' },
  { initials: 'MC', name: 'Mahima Chouksey', year: '3rd Year', batch: "CSE '28", role: 'Sponsorship Head', intern: 'HSBC', internStipend: '₹50K / mo', photo: '/photos/team/mahima-chouksey.webp', photoPosition: '50% 34%' },
  { initials: 'MK', name: 'Mustafa Koser', year: '3rd Year', batch: "CSE '28", role: 'Senior Executive', intern: 'Schrödinger', internStipend: '₹1.5L / mo', photo: '/photos/team/mustafa-koser.webp', photoPosition: '46% 44%' },
  { initials: 'AS', name: 'Agrima Soni', year: '3rd Year', batch: "CSE '28", role: 'Technical Head', intern: 'Visa', internStipend: '₹90K / mo', photo: '/photos/team/agrima-soni.webp', photoPosition: '46% 36%' },
  { initials: 'MG', name: 'Mohammad Gagan', year: '3rd Year', batch: "MDS '28", role: 'Technical Executive', intern: 'Barclays', internStipend: '₹75K / mo', achievements: 'Built & deployed ML projects (recommendation systems, computer vision, medical imaging) and mentored ML enthusiasts', photo: '/photos/team/mohammad-gagan.webp', photoPosition: '48% 58%' },
  { initials: 'VR', name: 'Vangala Varshith Reddy', year: '3rd Year', batch: "CSE '28", role: 'Content Head', intern: 'Qualcomm', internStipend: '₹60K / mo', photo: '/photos/team/vangala-varshith-reddy.webp', photoPosition: '46% 30%' },
  { initials: 'SD', name: 'Swapni Dubey', year: '3rd Year', batch: "CSE '28", role: 'Design Head', photo: '/photos/team/swapni-dubey.webp', photoPosition: '50% 40%' },
  { initials: 'SN', name: 'Sankalp Gupta', year: '3rd Year', batch: "CSE '28", role: 'Content Head', achievements: "ICPC'26 Regionalist · Codeforces Specialist (1508) · LeetCode Knight (2012) · CodeChef 3★ · CGPA 9.68", photo: '/photos/team/sankalp-gupta.webp', photoPosition: '50% 44%' },
  { initials: 'KV', name: 'Karthik V', year: '3rd Year', batch: "CSE '28", role: 'Promotion Head', achievements: "9.81 CGPA (Highest in 3rd Year) · ICPC'25 Regionalist · Codeforces 1419 · JPMC Hackathon Finalist · 10 SGPA (3rd Sem)", photo: '/photos/team/karthik-v.webp', photoPosition: '47% 46%' },
  { initials: 'TA', name: 'Tanishq Agrawal', year: '3rd Year', batch: "CSE '28", role: 'Event Head', achievements: "ICPC'26 Regionalist · CodeChef 3★ · Codeforces Specialist", photo: '/photos/team/tanishq-agrawal.webp', photoPosition: '48% 48%' },
  { initials: 'DB', name: 'Divyansh Bhuria', year: '3rd Year', batch: "MDS '28", role: 'Senior Executive', achievements: 'LeetCode Max Rating 2095', photo: '/photos/team/divyansh-bhuria.webp', photoPosition: '50% 6%' },
  { initials: 'AM', name: 'Ashish Mishra', year: '3rd Year', batch: "CSE '28", role: 'Promotional Head', achievements: 'CIIS Hackathon Finalist', photo: '/photos/team/ashish-mishra.webp', photoPosition: '46% 38%' },
  { initials: 'AM', name: 'Aarti Misra', year: '3rd Year', batch: "CSE '28", role: 'Senior Executive', intern: 'Qualcomm', internStipend: '₹60K / mo', photo: '/photos/team/aarti-misra.webp', photoPosition: '50% 24%' },
  { initials: 'AS', name: 'Ankush Shrivastav', year: '3rd Year', batch: "CSE '28", role: 'Social Media Head', photo: '/photos/team/ankush-shrivastav.webp', photoPosition: '50% 28%' },
]

export const VERTICALS = [
  {
    id: 'technical',
    title: 'Technical',
    desc: 'Architecting club platforms, setting contest problems, leading dev bootcamps, and mentoring freshers from basics to deployment.',
    items: ['Competitive Programming & DSA', 'Full-Stack Web & App Systems', 'AI / ML, Systems & Cloud', 'Hackathon Problem Setting'],
  },
  {
    id: 'sponsorship',
    title: 'Technical + Sponsorship',
    desc: 'Pairing technical fluency with strategic outreach — pitching tech brands, funding prize pools, and scaling flagship events.',
    items: ['Startup & Brand Partnerships', 'Pitch Decks & Negotiations', 'Event Budgeting & Ops', 'Community Outreach'],
  },
  {
    id: 'design',
    title: 'Technical + Graphic Designer',
    desc: 'Defining Vision CSE’s visual language — crafting futuristic UI/UX systems, posters, motion teasers, and event branding.',
    items: ['UI/UX & Frontend Craft', 'Brand Identity & Posters', 'Motion Reels & Teasers', 'Swag & Digital Media'],
  },
]

export const FAQS = [
  { q: 'What are Vision CSE’s main annual events?', a: 'Our two flagship yearly events at Auditorium, MANIT Bhopal are CodeCrux (CP & DSA workshop — CodeCrux 2.0 held 10–11 Oct 2026) and WebVision (2-day Web Development workshop — held 21–22 Feb 2026), alongside Maffick and ongoing contests.' },
  { q: 'Do you conduct coding contests for MANIT students?', a: 'Yes — going forward, Vision CSE hosts regular coding contests and AI/technical challenges for MANIT Bhopal students to sharpen DSA, logical thinking, and internship/placement readiness.' },
  { q: 'How do I get guidance and mentorship on WhatsApp?', a: 'Our WhatsApp guidance community is exclusively for MANIT Bhopal students. For privacy, the invite link is not displayed publicly — it is shared internally through campus groups and society coordinators.' },
  { q: 'How can I see photos from CodeCrux 2.0?', a: "Open the dedicated Gallery page from the top menu to browse all past editions, or click 'View Event Gallery →' directly on the CodeCrux 2.0 card." },
  { q: 'Has Vision CSE recruitment started?', a: 'No — recruitment has not started yet. Visit the Recruitment page to review our verticals, selection flow, and sign up for alerts when forms open.' },
  { q: 'What is Vision Arena?', a: 'Vision Arena (arena.visioncse.in) is our live coding and assessment platform for MANIT Bhopal students featuring timed contests with virtual practice, a Monaco editor supporting C++17, Python 3, Java & Node.js, proctored auto-saved MCQ assessments, and live leaderboards.' },
]

export const STACK = ['C++', 'PYTHON', 'DSA', 'AI / ML', 'HTML5', 'CSS3', 'JAVASCRIPT', 'REACT', 'NODE.JS', 'FASTAPI', 'POSTGRESQL', 'SYSTEM DESIGN', 'GIT', 'CODEFORCES', 'LEETCODE']

export const CLI_RESPONSES: Record<string, string> = {
  whoami: 'guest@vision-cse — CSE Dept., MANIT Bhopal',
  'ls verticals/': 'technical/   technical+sponsorship/   technical+graphic-designer/',
  'events --next': 'PAST    : WebVision (21–22 Feb 2026) · CodeCrux 2.0 (10–11 Oct 2026)\nONGOING : Contests for MANIT students + WhatsApp Guidance\nCHECK   : See /#events for the latest live registration portal',
  guidance: 'whatsapp : Active peer & senior mentorship for MANIT students\naccess   : Invite link is shared internally on campus (not posted publicly)',
  contact: 'email    : event@visioncse.in\nlocation : Dept. of CSE, MANIT Bhopal\nsupport  : WhatsApp Guidance Community + /team + /recruitment',
  help: 'Commands: whoami | ls verticals/ | events --next | guidance | contact | sudo make it happen | clear',
  'sudo make it happen': '[ OK ] permission granted. See you at the next contest & WebVision!',
}

export const ARENA_STANDINGS = [
  { rank: '#01', handle: 'scholar_cse_042', solved: '5 / 5', status: 'AC' },
  { rank: '#02', handle: 'scholar_mds_019', solved: '4 / 5', status: 'AC' },
  { rank: '#03', handle: 'scholar_cse_108', solved: '4 / 5', status: 'AC' },
  { rank: '#04', handle: 'scholar_cse_073', solved: '3 / 5', status: 'AC' },
  { rank: '#05', handle: 'scholar_mds_004', solved: '3 / 5', status: 'AC' },
]
