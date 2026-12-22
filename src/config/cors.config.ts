const ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:5173",
  "https://ai-learning-assistant-be.onrender.com",
  "https://ai-learning-assistant-fe.vercel.app",
];

// Vercel gives every branch and pull request of the frontend its own address,
// e.g. https://ai-learning-assistant-git-99fcb0-linh-nguyens-projects-dc2d9f17.vercel.app
const VERCEL_PREVIEW =
  /^https:\/\/ai-learning-assistant-[a-z0-9-]+-linh-nguyens-projects-dc2d9f17\.vercel\.app$/;

export const isAllowedOrigin = (origin: string): boolean =>
  ALLOWED_ORIGINS.includes(origin) || VERCEL_PREVIEW.test(origin);
