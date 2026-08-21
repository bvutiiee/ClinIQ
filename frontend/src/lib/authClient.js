import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const AUTH = `${BACKEND_URL}/api/auth`;

// All auth calls send cookies (session_token httpOnly).
const authClient = axios.create({
  baseURL: AUTH,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

export const loginWithSessionId = (session_id) =>
  authClient.post("/login", { session_id }).then((r) => r.data);

export const fetchMe = () =>
  authClient.get("/me").then((r) => r.data);

export const logout = () =>
  authClient.post("/logout").then((r) => r.data);
