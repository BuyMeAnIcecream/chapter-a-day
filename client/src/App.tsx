import { useState } from "react";
import { Dashboard } from "./pages/Dashboard";
import { Copyright } from "./pages/Copyright";
import { BookPage, BooksIndex } from "./pages/Books";
import { parseRoute } from "./utils/routes";
import "./App.css";

const TOKEN_KEY = "chapter_a_day_token";
const USERNAME_KEY = "chapter_a_day_username";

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

  const route = parseRoute(window.location.pathname);

  if (route.page === "copyright") {
    return (
      <div className="app">
        <Copyright />
      </div>
    );
  }

  if (route.page === "books") {
    return (
      <div className="app">
        <BooksIndex />
      </div>
    );
  }

  if (route.page === "book") {
    return (
      <div className="app">
        <BookPage slug={route.book} />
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
        chapterRef={route.page === "chapter" ? route.chapterRef : null}
      />
    </div>
  );
}

export default App;
