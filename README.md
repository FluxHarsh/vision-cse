## 📁 Project Structure

The project follows a **separated frontend and backend architecture** to keep the codebase modular, scalable, and easy to maintain.

The following is a **rough reference structure** to help developers understand how the project can be organized. It is not a strict structure that everyone must follow exactly. Folders and files can be added or modified as development progresses.

```text
vision-cse/
│
├── frontend/                       # React + TypeScript + Vite
│   ├── public/                     # Static files served directly
│   ├── src/
│   │   ├── assets/                 # Images, icons, fonts and other assets
│   │   │
│   │   ├── components/             # Reusable shared UI components
│   │   │
│   │   ├── features/               # Feature-specific modules
│   │   │   ├── home/               # Main website homepage
│   │   │   │   ├── components/     # Homepage-specific components
│   │   │   │   ├── sections/       # Homepage sections
│   │   │   │   └── Home.tsx        # Main homepage component
│   │   │   │
│   │   │   ├── arena/              # Coding contests and assessments
│   │   │   │   ├── components/     # Arena-specific components
│   │   │   │   ├── contests/       # Coding contest functionality
│   │   │   │   ├── assessments/    # MCQ assessment functionality
│   │   │   │   └── Arena.tsx       # Main Arena page component
│   │   │   │
│   │   │   ├── recruitment/        # Club recruitment module
│   │   │   │   ├── components/     # Recruitment-specific components
│   │   │   │   └── Recruitment.tsx # Main recruitment page
│   │   │   │
│   │   │   └── registration/       # Event and user registration module
│   │   │       ├── components/     # Registration-specific components
│   │   │       └── Registration.tsx # Main registration page
│   │   │
│   │   ├── routes/                 # Application routing
│   │   │   └── AppRoutes.tsx       # Defines application routes
│   │   │
│   │   ├── hooks/                  # Custom React hooks
│   │   ├── context/                # React Context providers
│   │   ├── services/               # API calls and integrations
│   │   ├── utils/                  # Helper functions
│   │   ├── types/                  # TypeScript interfaces and types
│   │   ├── App.tsx                 # Root application component
│   │   ├── main.tsx                # Application entry point
│   │   └── index.css               # Global styles
│   │
│   ├── package.json                # Frontend dependencies and scripts
│   └── vite.config.ts              # Vite configuration
│
├── backend/                        # Node.js + Express + TypeScript
│   ├── src/
│   │   ├── config/                 # Database and environment config
│   │   ├── controllers/            # Request handlers
│   │   ├── routes/                 # API route definitions
│   │   ├── middleware/             # Authentication and authorization
│   │   ├── services/               # Business logic
│   │   ├── models/                 # Database models/schemas
│   │   ├── validators/             # Request validation
│   │   ├── utils/                  # Helper functions
│   │   ├── types/                  # TypeScript types and interfaces
│   │   ├── app.ts                  # Express application setup
│   │   └── server.ts               # Backend entry point
│   │
│   └── package.json                # Backend dependencies and scripts
│
├── .gitignore                      # Files excluded from Git
├── README.md                       # Project documentation
└── package.json                    # Root scripts and workspace configuration
```

### 👨‍💻 Development Guidelines

**1. Feature-based development**

Keep feature-specific components, pages, hooks, API calls, and logic inside their respective folders under `frontend/src/features/`.

For example, all recruitment-related code should stay inside `features/recruitment/`, while homepage-related code should stay inside `features/home/`.


**2. Branch-based development**

Example branch mapping:

```text
Branches:
│
├── harsh/arena          → frontend/src/features/arena/
├── ankur/home           → frontend/src/features/home/
├── sankalp/recruitment  → frontend/src/features/recruitment/
└── namish/registration  → frontend/src/features/registration/
```

This keeps development independent and makes collaboration and code reviews easier.

### 🌿 Git Workflow

- `main` — Stable, production-ready code.
- `developer/feature-name` — Individual feature development branches.
- Every developer must work on their own branch.
- Create a Pull Request (PR) to merge changes into `main`.
- PRs must be reviewed and approved before merging.
- Avoid pushing directly to `main`.
- Keep your branch updated with the latest changes from `main`.

### ⚠️ Important

Before starting development:

1. Switch to the `main` branch.
2. Pull the latest changes from the remote repository.
3. Create your own feature branch.
4. Work only on your assigned module.
5. Commit and push your changes to your branch.
6. Create a Pull Request when your work is ready for review.


## Vision CSE Events frontend (mock mode)

- Start the Vite app with `npm run dev` (port 5175).
- Browser MSW is enabled by default during Vite development. Set `VITE_USE_MOCKS=false` in `frontend/.env.local` only when the API server is available, and set `VITE_API_BASE_URL` to its origin. Production builds do not enable mocks by default.
- Mock login accounts (for local development only):
  - Admin: `admin1@visioncse.in` / `AdminOne@2026`
  - Moderator: `mod1@visioncse.in` / `ModOne@2026`
  - Participant: `student@visioncse.in` / `Student@2026`
- The mock worker is registered from `frontend/public/mockServiceWorker.js`. Mock responses and credentials are development-only and must not be used in production.
