import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Trash2, AlertCircle, CheckCircle } from "lucide-react";

interface Movie {
  id: string;
  title: string;
  imageUrl?: string;
  link: string;
  category: string;
  hidden: boolean;
  site: string;
  dateAdded: string;
  isFavorite: boolean;
}

const MovieManagement = () => {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [duplicates, setDuplicates] = useState<Movie[][]>([]);
  const [selectedDuplicates, setSelectedDuplicates] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Load movies from database
  useEffect(() => {
    const loadMovies = async () => {
      try {
        // In a real app, this would be an API call
        // For demo purposes, we'll simulate loading from the database
        const response = await fetch('/database_chunks/app_database1.json');
        const data = await response.json();
        setMovies(data.movies_info || []);
        setIsLoading(false);
      } catch (error) {
        console.error("Error loading movies:", error);
        setIsLoading(false);
      }
    };

    loadMovies();
  }, []);

  // Find duplicates based on title similarity
  useEffect(() => {
    if (movies.length === 0) return;

    // Create a map to store movies by normalized title
    const titleMap = new Map<string, Movie[]>();

    movies.forEach(movie => {
      // Normalize title for comparison (remove special characters, convert to lowercase)
      const normalizedTitle = movie.title
        .toLowerCase()
        .replace(/[^\w\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!titleMap.has(normalizedTitle)) {
        titleMap.set(normalizedTitle, []);
      }
      titleMap.get(normalizedTitle)?.push(movie);
    });

    // Extract duplicate groups
    const duplicateGroups = Array.from(titleMap.values()).filter(group => group.length > 1);
    setDuplicates(duplicateGroups);
  }, [movies]);

  // Handle selection of duplicate groups
  const handleSelectGroup = (groupId: string, checked: boolean) => {
    const newSelected = new Set(selectedDuplicates);
    if (checked) {
      newSelected.add(groupId);
    } else {
      newSelected.delete(groupId);
    }
    setSelectedDuplicates(newSelected);
  };

  // Remove selected duplicates
  const handleRemoveDuplicates = () => {
    if (selectedDuplicates.size === 0) return;

    // Create a set of movie IDs to keep (first one from each group)
    const moviesToKeep = new Set<string>();
    const moviesToRemove = new Set<string>();

    duplicates.forEach((group, index) => {
      const groupId = `group-${index}`;
      if (selectedDuplicates.has(groupId)) {
        // Keep the first movie, remove the rest
        moviesToKeep.add(group[0].id);
        for (let i = 1; i < group.length; i++) {
          moviesToRemove.add(group[i].id);
        }
      }
    });

    // Update movies list
    setMovies(prevMovies => prevMovies.filter(movie => !moviesToRemove.has(movie.id)));
    setSelectedDuplicates(new Set());
    setSuccessMessage(`تم حذف ${moviesToRemove.size} فيلم مكرر بنجاح!`);

    // Clear success message after 3 seconds
    setTimeout(() => setSuccessMessage(""), 3000);
  };

  // Filter duplicates based on search term
  const filteredDuplicates = duplicates.filter(group => {
    if (!searchTerm) return true;
    return group.some(movie => 
      movie.title.toLowerCase().includes(searchTerm.toLowerCase())
    );
  });

  return (
    <div className="container mx-auto p-4">
      <header className="mb-6">
        <h1 className="text-3xl font-bold">إدارة الأفلام</h1>
      </header>

      {successMessage && (
        <Alert className="mb-6 bg-green-50 border-green-200">
          <CheckCircle className="h-4 w-4 text-green-600" />
          <AlertDescription className="text-green-800">
            {successMessage}
          </AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="duplicates" className="space-y-4">
        <TabsList>
          <TabsTrigger value="duplicates">الأفلام المكررة</TabsTrigger>
          <TabsTrigger value="all">جميع الأفلام</TabsTrigger>
        </TabsList>

        <TabsContent value="duplicates" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-amber-500" />
                اكتشف الأفلام المكررة
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    تم العثور على {duplicates.length} مجموعات من الأفلام المكررة
                  </p>
                  <div className="flex items-center gap-2">
                    <Input
                      placeholder="ابحث عن أفلام مكررة..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-64"
                    />
                    <Button
                      onClick={handleRemoveDuplicates}
                      disabled={selectedDuplicates.size === 0}
                      variant="destructive"
                      className="flex items-center gap-2"
                    >
                      <Trash2 className="h-4 w-4" />
                      حذف المكررات المحددة ({selectedDuplicates.size})
                    </Button>
                  </div>
                </div>

                {isLoading ? (
                  <div className="flex justify-center py-8">
                    <p>جاري تحميل الأفلام...</p>
                  </div>
                ) : filteredDuplicates.length === 0 ? (
                  <div className="text-center py-8">
                    <p className="text-muted-foreground">
                      {searchTerm ? "لا توجد نتائج مطابقة لبحثك" : "لا توجد أفلام مكررة"}
                    </p>
                  </div>
                ) : (
                  <ScrollArea className="h-[500px] rounded-md border">
                    <div className="p-4 space-y-4">
                      {filteredDuplicates.map((group, groupIndex) => {
                        const groupId = `group-${groupIndex}`;
                        const isSelected = selectedDuplicates.has(groupId);

                        return (
                          <Card key={groupId} className={isSelected ? "border-blue-500 bg-blue-50" : ""}>
                            <CardHeader className="pb-2">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <Checkbox
                                    id={groupId}
                                    checked={isSelected}
                                    onCheckedChange={(checked) => handleSelectGroup(groupId, !!checked)}
                                  />
                                  <Badge variant="outline">{group.length} نسخ</Badge>
                                  <label htmlFor={groupId} className="font-medium cursor-pointer">
                                    {group[0].title}
                                  </label>
                                </div>
                              </div>
                            </CardHeader>
                            <CardContent>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {group.map((movie, movieIndex) => (
                                  <div key={movie.id} className="flex items-center gap-3 p-2 rounded-md bg-white">
                                    <div className="w-12 h-16 bg-gray-200 rounded overflow-hidden flex-shrink-0">
                                      {movie.imageUrl && (
                                        <img 
                                          src={movie.imageUrl} 
                                          alt={movie.title}
                                          className="w-full h-full object-cover"
                                          onError={(e) => {
                                            e.currentTarget.src = "https://picsum.photos/seed/error/48/64.jpg";
                                          }}
                                        />
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <p className="text-sm font-medium truncate">{movie.title}</p>
                                      <p className="text-xs text-muted-foreground">
                                        {movie.category} • {movie.site}
                                      </p>
                                      <p className="text-xs text-muted-foreground">
                                        {new Date(movie.dateAdded).toLocaleDateString('ar-SA')}
                                      </p>
                                    </div>
                                    {movieIndex === 0 && (
                                      <Badge variant="secondary" className="flex-shrink-0">
                                        سيتم الاحتفاظ به
                                      </Badge>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </div>
                  </ScrollArea>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="all" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>جميع الأفلام ({movies.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {movies.map(movie => (
                  <Card key={movie.id}>
                    <CardHeader className="pb-2">
                      <div className="w-full h-32 bg-gray-200 rounded-md overflow-hidden">
                        {movie.imageUrl && (
                          <img 
                            src={movie.imageUrl} 
                            alt={movie.title}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              e.currentTarget.src = "https://picsum.photos/seed/error/300/128.jpg";
                            }}
                          />
                        )}
                      </div>
                      <CardTitle className="text-sm">{movie.title}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">الفئة: {movie.category}</p>
                        <p className="text-xs text-muted-foreground">المصدر: {movie.site}</p>
                        <div className="flex items-center gap-2">
                          <a 
                            href={movie.link} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-xs text-blue-500 hover:underline"
                          >
                            مشاهدة
                          </a>
                          {movie.isFavorite && <Badge variant="secondary" className="text-xs">مفضل</Badge>}
                          {movie.hidden && <Badge variant="outline" className="text-xs">مخفي</Badge>}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default MovieManagement;
