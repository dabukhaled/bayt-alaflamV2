import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Link } from "react-router-dom";

const Index = () => {
  const [movies, setMovies] = useState([]);
  const [isDragging, setIsDragging] = useState(false);

  const parseHtmlBookmarks = (htmlContent) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlContent, "text/html");
    const links = Array.from(doc.querySelectorAll("a"));
    return links.map((link, index) => ({
      id: `dnd-${Date.now()}-${index}`,
      title: link.textContent || "No Title",
      url: link.href,
    }));
  };

  const handleFileChange = (event) => {
    const file = event.target.files[0];
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target.result;
        const importedMovies = parseHtmlBookmarks(content);
        setMovies((prevMovies) => [...prevMovies, ...importedMovies]);
      } catch (error) {
        console.error("Error parsing HTML file:", error);
        alert("Error parsing HTML file. Please check the file format.");
      }
    };
    reader.readAsText(file);
  };

  const handleDrop = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);

    const html = event.dataTransfer.getData("text/html");
    console.log("Dropped HTML:", html);
    if (html) {
      try {
        const importedMovies = parseHtmlBookmarks(html);
        setMovies((prevMovies) => [...prevMovies, ...importedMovies]);
      } catch (error) {
        console.error("Error parsing dropped HTML:", error);
        alert("Error parsing dropped content.");
      }
    }
  }, []);

  const handleDragOver = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const handleDragEnter = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }, []);

  return (
    <div
      className={`container mx-auto p-4 ${isDragging ? "border-4 border-dashed border-blue-500" : ""}`}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
    >
      <header className="mb-4 flex justify-between items-center">
        <h1 className="text-3xl font-bold">Movie Library</h1>
        <Link to="/admin/movies">
          <Button variant="outline">إدارة الأفلام</Button>
        </Link>
      </header>

      <section className="mb-8">
        <Card>
          <CardHeader>
            <CardTitle>Import Movies</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-2">Select an HTML bookmarks file to import movies from, or drag and drop a bookmark folder here.</p>
            <div className="flex items-center space-x-2">
              <Input type="file" accept=".html" onChange={handleFileChange} className="max-w-xs" />
            </div>
          </CardContent>
        </Card>
      </section>

      <section>
        <h2 className="mb-4 text-2xl font-bold">Movies</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {movies.map((movie) => (
            <Card key={movie.id}>
              <CardHeader>
                <CardTitle>{movie.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <a href={movie.url} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">
                  Watch Movie
                </a>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
};

export default Index;
