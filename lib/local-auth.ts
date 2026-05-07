"use client";

export type LocalUser = {
  id: string;
  email: string;
};

const TOKEN_KEY = "rag_studio_token";
const USER_KEY = "rag_studio_user";

export function saveLocalSession(token: string, user: LocalUser) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function getLocalToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getLocalUser() {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as LocalUser;
  } catch {
    return null;
  }
}

export function clearLocalSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}
