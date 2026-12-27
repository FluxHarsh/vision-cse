export interface VisionEvent {
  id: string
  galleryKey: 'codecrux2' | 'webwizards' | 'codecrux1'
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
  event: 'codecrux2' | 'webwizards' | 'codecrux1'
  eventLabel: string
  date: string
  title: string
  /** Set a real path (e.g. "/photos/codecrux-1.jpg") to display the photo */
  src: string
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
}

export const EVENTS: VisionEvent[] = [
  {
    id: 'WEBWIZ-2027',
    galleryKey: 'webwizards',
    title: 'WebWizards — Web Development Workshop',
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
    title: 'WebWizards — 2-Day Web Development Workshop',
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
    note: 'View photos from our 2025 edition',
  },
]

/* Drop real .jpg/.png files into frontend/public/photos/ and set `src` below */
export const GALLERY_PHOTOS: GalleryPhoto[] = [
  { id: 'p1', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: 'Opening Keynote — Auditorium', src: '' },
  { id: 'p2', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: 'Live CP & DSA Coding Session', src: '' },
  { id: 'p3', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: 'Hands-On Mentorship & Debugging', src: '' },
  { id: 'p4', event: 'codecrux2', eventLabel: 'CodeCrux 2.0', date: '10–11 Oct 2026', title: 'Winners & Group Snapshot', src: '' },
  { id: 'p5', event: 'webwizards', eventLabel: 'WebWizards', date: '21–22 Feb 2026', title: 'Frontend Build Session — HTML/CSS/JS', src: '' },
  { id: 'p6', event: 'webwizards', eventLabel: 'WebWizards', date: '21–22 Feb 2026', title: 'Full-Stack Demo & Team Photo', src: '' },
  { id: 'p7', event: 'codecrux1', eventLabel: 'CodeCrux 1.0', date: '11–12 Oct 2025', title: 'Inaugural Workshop Hall', src: '' },
  { id: 'p8', event: 'codecrux1', eventLabel: 'CodeCrux 1.0', date: '11–12 Oct 2025', title: 'Algorithm Walkthrough & Q&A', src: '' },
]

/* Active Vision CSE roster — ordered strictly: 4th Year (Batch '27) then 3rd Year (Batch '28).
   Member photos are stored in frontend/public/photos/team/. */
export const TEAM: TeamMember[] = [
  // ==================== 4TH YEAR · BATCH OF 2027 ====================
  { initials: 'AS', name: 'Aryan Saxena', year: '4th Year', batch: "CSE '27", placement: 'Pocket FM', placementPackage: '25 LPA', intern: 'Pocket FM', internStipend: '₹75K / mo', photo: '/photos/team/aryan-saxena.webp' },
  { initials: 'SP', name: 'Shreyas Patil', year: '4th Year', batch: "CSE '27", placement: 'Qualcomm', placementPackage: '34 LPA', intern: 'Microsoft', internStipend: '₹1.25L / mo', photo: '/photos/team/shreyas-patil.webp' },
  { initials: 'PS', name: 'Prakhar Sharma', year: '4th Year', batch: "CSE '27", placement: 'HSBC', placementPackage: '16 LPA', intern: 'HSBC', internStipend: '₹50K / mo', photo: '/photos/team/prakhar-sharma.webp' },
  { initials: 'GS', name: 'Gaurav Shukla', year: '4th Year', batch: "CSE '27", placement: 'Amazon', placementPackage: '50 LPA', photo: '/photos/team/gaurav-shukla.webp' },
  { initials: 'DP', name: 'Dhruv Singh Parihar', year: '4th Year', batch: "CSE '27", placement: 'Texas Instruments', placementPackage: '46.7 LPA', intern: 'Amazon', internStipend: '₹1.45L / mo', photo: '/photos/team/dhruv-singh-parihar.webp' },
  { initials: 'JP', name: 'Jatin Patidar', year: '4th Year', batch: "CSE '27", placement: 'PayPal', placementPackage: '44 LPA', intern: 'PayPal', internStipend: '₹1L / mo', photo: '/photos/team/jatin-patidar.webp' },
  { initials: 'SJ', name: 'Shravan Joshi', year: '4th Year', batch: "CSE '27", placement: 'Visa Inc.', placementPackage: '35 LPA', intern: 'Visa Inc.', internStipend: '₹90K / mo', photo: '/photos/team/shravan-joshi.webp' },
  { initials: 'KV', name: 'Krishna Verma', year: '4th Year', batch: "CSE '27", placement: 'Visa Inc.', placementPackage: '35 LPA', intern: 'Visa Inc.', internStipend: '₹90K / mo', photo: '/photos/team/krishna-verma.webp' },
  { initials: 'MA', name: 'Muskan Agrawal', year: '4th Year', batch: "CSE '27", placement: 'Myntra', placementPackage: '30 LPA', photo: '/photos/team/muskan-agrawal.webp' },
  { initials: 'NN', name: 'Nistha Nayak', year: '4th Year', batch: "CSE '27", placement: 'Pocket FM', placementPackage: '25 LPA', photo: '/photos/team/nistha-nayak.webp' },
  { initials: 'AT', name: 'Ansh Tripathi', year: '4th Year', batch: "CSE '27", placement: 'HSBC', placementPackage: '16 LPA', intern: 'Goldman Sachs', internStipend: '₹1.64L / mo', photo: '/photos/team/ansh-tripathi.webp' },
  { initials: 'DS', name: 'Disha Singla', year: '4th Year', batch: "CSE '27", role: 'Technical Executive', placement: 'Mastercard', placementPackage: '16 LPA', intern: 'Mastercard', internStipend: '₹40K / mo', photo: '/photos/team/disha-singla.webp' },
  { initials: 'SV', name: 'Satyam Vatsal', year: '4th Year', batch: "CSE '27", placement: 'HSBC', placementPackage: '15 LPA', intern: 'HSBC', internStipend: '₹50K / mo', photo: '/photos/team/satyam-vatsal.webp' },
  { initials: 'AK', name: 'Aakrisht Singh', year: '4th Year', batch: "CSE '27", placement: 'IndusInd Bank', placementPackage: '14 LPA', intern: 'Texas Instruments', internStipend: '₹75K / mo', photo: '/photos/team/aakrisht-singh.webp' },
  { initials: 'AD', name: 'Aditya Dube', year: '4th Year', batch: "CSE '27", placement: 'IndusInd Bank', placementPackage: '14 LPA', photo: '/photos/team/aditya-dube.webp' },
  { initials: 'AP', name: 'Aditya Patel', year: '4th Year', batch: "CSE '27", placement: 'Accenture', placementPackage: '13.6 LPA', photo: '/photos/team/aditya-patel.webp' },
  { initials: 'HN', name: 'Hashmat Nizami', year: '4th Year', batch: "CSE '27", placement: 'Toshiba', placementPackage: '13 LPA', intern: 'Toshiba', internStipend: '₹45K / mo', photo: '/photos/team/hashmat-nizami.webp' },
  { initials: 'TG', name: 'Tarun Gupta', year: '4th Year', batch: "MDS '27", placement: 'Amazon', placementPackage: '50 LPA', intern: 'Amazon', internStipend: '₹1.3L / mo', photo: '/photos/team/tarun-gupta.webp' },

  // ==================== 3RD YEAR · BATCH OF 2028 ====================
  { initials: 'MS', name: 'Mohit Kumar Sahu', year: '3rd Year', batch: "CSE '28", role: 'Co-Coordinator (Admin)', achievements: 'Highest SGPA (9.82) in 4th Sem CSE · Codeforces 1310 · LeetCode 1794', photo: '/photos/team/mohit-kumar-sahu.webp' },
  { initials: 'AM', name: 'Amol Sharma', year: '3rd Year', batch: "CSE '28", role: 'Co-Coordinator (Event)', photo: '/photos/team/amol-sharma.webp' },
  { initials: 'SG', name: 'Suyash Gupta', year: '3rd Year', batch: "CSE '28", role: 'Treasurer', photo: '/photos/team/suyash-gupta.webp' },
  { initials: 'KG', name: 'Krishna Gupta', year: '3rd Year', batch: "CSE '28", role: 'Technical Head', intern: 'Schrödinger', internStipend: '₹1.5L / mo', photo: '/photos/team/krishna-gupta.webp' },
  { initials: 'AP', name: 'Aditya Patil', year: '3rd Year', batch: "CSE '28", role: 'Sponsorship Head', photo: '/photos/team/aditya-patil.webp' },
  { initials: 'MK', name: 'Mustafa Koser', year: '3rd Year', batch: "CSE '28", role: 'Senior Executive', intern: 'Schrödinger', internStipend: '₹1.5L / mo', photo: '/photos/team/mustafa-koser.webp' },
  { initials: 'AS', name: 'Agrima Soni', year: '3rd Year', batch: "CSE '28", role: 'Technical Head', intern: 'Visa', internStipend: '₹90K / mo', photo: '/photos/team/agrima-soni.webp' },
  { initials: 'MG', name: 'Mohammad Gagan', year: '3rd Year', batch: "MDS '28", role: 'Technical Executive', intern: 'Barclays', internStipend: '₹75K / mo', achievements: 'Built & deployed ML projects (recommendation systems, computer vision, medical imaging) and mentored ML enthusiasts', photo: '/photos/team/mohammad-gagan.webp' },
  { initials: 'VR', name: 'Vangala Varshith Reddy', year: '3rd Year', batch: "CSE '28", role: 'Content Head', intern: 'Qualcomm', internStipend: '₹60K / mo', photo: '/photos/team/vangala-varshith-reddy.webp' },
  { initials: 'AM', name: 'Aarti Misra', year: '3rd Year', batch: "CSE '28", role: 'Senior Executive', intern: 'Qualcomm', internStipend: '₹60K / mo', photo: '/photos/team/aarti-misra.webp' },
  { initials: 'MC', name: 'Mahima Chouksey', year: '3rd Year', batch: "CSE '28", role: 'Sponsorship Head', intern: 'HSBC', internStipend: '₹50K / mo', photo: '/photos/team/mahima-chouksey.webp' },
  { initials: 'SN', name: 'Sankalp Gupta', year: '3rd Year', batch: "CSE '28", role: 'Content Head', achievements: "ICPC'26 Regionalist · Codeforces Specialist (1508) · LeetCode Knight (2012) · CodeChef 3★ · CGPA 9.68", photo: '/photos/team/sankalp-gupta.webp' },
  { initials: 'KV', name: 'Karthik V', year: '3rd Year', batch: "CSE '28", role: 'Promotion Head', achievements: "9.81 CGPA (Highest in 3rd Year) · ICPC'25 Regionalist · Codeforces 1419 · JPMC Hackathon Finalist · 10 SGPA (3rd Sem)", photo: '/photos/team/karthik-v.webp' },
  { initials: 'TA', name: 'Tanishq Agrawal', year: '3rd Year', batch: "CSE '28", role: 'Event Head', achievements: "ICPC'26 Regionalist · CodeChef 3★ · Codeforces Specialist", photo: '/photos/team/tanishq-agrawal.webp' },
  { initials: 'DB', name: 'Divyansh Bhuria', year: '3rd Year', batch: "MDS '28", role: 'Senior Executive', achievements: 'LeetCode Max Rating 2095', photo: '/photos/team/divyansh-bhuria.webp' },
  { initials: 'AM', name: 'Ashish Mishra', year: '3rd Year', batch: "CSE '28", role: 'Promotional Head', achievements: 'CIIS Hackathon Finalist', photo: '/photos/team/ashish-mishra.webp' },
  { initials: 'SD', name: 'Swapni Dubey', year: '3rd Year', batch: "CSE '28", role: 'Design Head', photo: '/photos/team/swapni-dubey.webp' },
  { initials: 'AS', name: 'Ankush Shrivastav', year: '3rd Year', batch: "CSE '28", role: 'Social Media Head', photo: '/photos/team/ankush-shrivastav.webp' },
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
  { q: 'What are Vision CSE’s main annual events?', a: 'Our two flagship yearly events at Auditorium, MANIT Bhopal are CodeCrux (CP & DSA workshop — CodeCrux 2.0 held 10–11 Oct) and WebWizards (Web Development workshop — upcoming on 30–31 Jan).' },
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
  'events --next': 'UPCOMING: WebWizards (30–31 Jan 2027) @ Auditorium, MANIT\nRECENT  : CodeCrux 2.0 (10–11 Oct 2026) — Gallery available\nONGOING : Contests for MANIT students + WhatsApp Guidance',
  guidance: 'whatsapp : Active peer & senior mentorship for MANIT students\naccess   : Invite link is shared internally on campus (not posted publicly)',
  contact: 'email    : event@visioncse.in\nlocation : Dept. of CSE, MANIT Bhopal\nsupport  : WhatsApp Guidance Community + /team + /recruitment',
  help: 'Commands: whoami | ls verticals/ | events --next | guidance | contact | sudo make it happen | clear',
  'sudo make it happen': '[ OK ] permission granted. See you at the next contest & WebWizards!',
}

export const ARENA_STANDINGS = [
  { rank: '#01', handle: 'scholar_cse_042', solved: '5 / 5', status: 'AC' },
  { rank: '#02', handle: 'scholar_mds_019', solved: '4 / 5', status: 'AC' },
  { rank: '#03', handle: 'scholar_cse_108', solved: '4 / 5', status: 'AC' },
  { rank: '#04', handle: 'scholar_cse_073', solved: '3 / 5', status: 'AC' },
  { rank: '#05', handle: 'scholar_mds_004', solved: '3 / 5', status: 'AC' },
]
