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
  role: string
  group: 'LEADS' | 'TECHNICAL' | 'DESIGN & OPS'
  batch: string
  bio: string
  github: string
  linkedin: string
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
    type: 'ARCHIVE · 2025',
    status: 'ARCHIVED',
    statusClass: 'status-fast',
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

/* Placeholder roster — replace with your active tenure members */
export const TEAM: TeamMember[] = [
  { initials: 'AS', name: 'Aarav Sharma', role: 'President', group: 'LEADS', batch: "CSE '26", bio: 'Leading society strategy, CodeCrux 2.0, WebWizards, and MANIT technical initiatives.', github: 'https://github.com/', linkedin: 'https://linkedin.com/' },
  { initials: 'IP', name: 'Ishita Patel', role: 'Vice President', group: 'LEADS', batch: "CSE '26", bio: 'Coordinating partnerships, sponsorships, and workshop operations.', github: 'https://github.com/', linkedin: 'https://linkedin.com/' },
  { initials: 'RV', name: 'Rohan Verma', role: 'Technical Lead', group: 'TECHNICAL', batch: "CSE '26", bio: 'Driving CP & DSA curriculum, CodeCrux problem setting, and Arena contests.', github: 'https://github.com/', linkedin: 'https://linkedin.com/' },
  { initials: 'AK', name: 'Ananya Kulkarni', role: 'Web & Arena Lead', group: 'TECHNICAL', batch: "MDS '26", bio: 'Architecting WebWizards workshops and the Vision Arena contest platform.', github: 'https://github.com/', linkedin: 'https://linkedin.com/' },
  { initials: 'KS', name: 'Kabir Singh', role: 'Systems & Backend Lead', group: 'TECHNICAL', batch: "CSE '27", bio: 'Maintains recruitment, events, and backend infrastructure.', github: 'https://github.com/', linkedin: 'https://linkedin.com/' },
  { initials: 'MR', name: 'Meera Rao', role: 'Design Head', group: 'DESIGN & OPS', batch: "CSE '27", bio: 'Owns brand identity, event posters, UI/UX systems, and motion reels.', github: 'https://github.com/', linkedin: 'https://linkedin.com/' },
  { initials: 'DG', name: 'Dev Gupta', role: 'Sponsorship Lead', group: 'DESIGN & OPS', batch: "MDS '27", bio: 'Connects developer communities, startups, and sponsors with Vision CSE.', github: 'https://github.com/', linkedin: 'https://linkedin.com/' },
  { initials: 'ST', name: 'Sneha Tiwari', role: 'PR & Content Lead', group: 'DESIGN & OPS', batch: "CSE '27", bio: 'Leads communications, campus outreach, and event storytelling.', github: 'https://github.com/', linkedin: 'https://linkedin.com/' },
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
  { q: 'How can I see photos from CodeCrux 2.0?', a: "Click 'View Gallery →' directly on the CodeCrux 2.0 event card, or browse the dedicated Photo Gallery section on this page." },
  { q: 'Has Vision CSE recruitment started?', a: 'No — recruitment has not started yet. Visit the Recruitment page to review our verticals, selection flow, and sign up for alerts when forms open.' },
  { q: 'What is Vision Arena?', a: 'Vision Arena is our upcoming platform built for MANIT Bhopal students to host timed coding contests and MCQ assessments with live leaderboards.' },
  { q: 'Where can I see the Vision CSE team?', a: "Click 'Team' in the navigation bar to open the dedicated Core Team page (/team)." },
]

export const STACK = ['C++', 'PYTHON', 'HTML5', 'CSS3', 'JAVASCRIPT', 'REACT', 'NODE.JS', 'FASTAPI', 'POSTGRESQL', 'SUPABASE', 'GIT', 'LINUX', 'DSA', 'CODEFORCES', 'LEETCODE']

export const CLI_RESPONSES: Record<string, string> = {
  whoami: 'guest@vision-cse — MANIT Bhopal',
  'ls verticals/': 'technical/   technical+sponsorship/   technical+graphic-designer/',
  'events --next': 'UPCOMING: WebWizards (30–31 Jan 2027) @ Auditorium, MANIT\nRECENT  : CodeCrux 2.0 (10–11 Oct 2026) — Gallery available\nPLANNED : Vision Arena Contests for MANIT students',
  contact: 'email    : contact@visionmanit.com\nlocation : Dept. of CSE, MANIT Bhopal\nroutes   : /team · /recruitment (not started yet)',
  help: 'Commands: whoami | ls verticals/ | events --next | contact | sudo make it happen | clear',
  'sudo make it happen': '[ OK ] permission granted. See you at WebWizards on Jan 30–31.',
}

export const ARENA_STANDINGS = [
  { rank: '#01', handle: 'scholar_cse_042', solved: '5 / 5', status: 'AC' },
  { rank: '#02', handle: 'scholar_mds_019', solved: '4 / 5', status: 'AC' },
  { rank: '#03', handle: 'scholar_cse_108', solved: '4 / 5', status: 'AC' },
  { rank: '#04', handle: 'scholar_cse_073', solved: '3 / 5', status: 'AC' },
  { rank: '#05', handle: 'scholar_mds_004', solved: '3 / 5', status: 'AC' },
]
