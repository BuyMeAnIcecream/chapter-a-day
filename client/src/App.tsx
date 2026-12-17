import { useState } from "react";
import { Dashboard } from "./pages/Dashboard";
import { Copyright } from "./pages/Copyright";
import type { ChapterRef } from "./types";
import "./App.css";

const TOKEN_KEY = "chapter_a_day_token";
const USERNAME_KEY = "chapter_a_day_username";

/** A chapter page like /john/3 or /1-corinthians/13 (the server 404s unknown books) */
const parseChapterRef = (pathname: string): ChapterRef | null => {
  const match = pathname.match(/^\/([a-z0-9-]+)\/(\d{1,3})\/?$/i);
  return match ? { book: match[1].toLowerCase(), chapterNumber: Number(match[2]) } : null;
};

function App() {
  const [token, setToken] = useState<string | null>(
    localStorage.getItem(TOKEN_KEY)
  );
  const [username, setUsername] = useState<string | null>(
    localStorage.getItem(USERNAME_KEY)
  );

  const handleAuthSuccess = (newToken: string, userUsername: string) => {
    localStorage.setItem(TOKEN_KEY, newToken);
    localStorage.setItem(USERNAME_KEY, userUsername);
    setToken(newToken);
    setUsername(userUsername);
  };

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USERNAME_KEY);
    setToken(null);
    setUsername(null);
  };

  if (window.location.pathname === "/copyright") {
    return (
      <div className="app">
        <Copyright />
      </div>
    );
  }

  return (
    <div className="app">
      <Dashboard 
        token={token} 
        username={username} 
        onLogout={handleLogout}
        onAuthSuccess={handleAuthSuccess}
        chapterRef={parseChapterRef(window.location.pathname)}
      />
    </div>
  );
}

export default App;
