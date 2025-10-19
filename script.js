// Global State & Initialization
let appData = {
    movies: [],
    settings: {
        fullPassword: '5555',
        familyPassword: '565999',
        loginPageEnabled: true,
        familyMode: false
    },
    categoryTotalCounts: {}, // To store total counts from manifest.json
    currentSection: 'all',
    currentPage: 1,
    itemsPerPage: 100,
    zoomLevel: 100,
    accessMode: 'guest'
};
let isInitialized = false;
let dataWorker;

// Attach primary event listeners on DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
    console.log("DOM fully loaded. Attaching events.");
    
    loadDataFromLocalStorage();
    const isFirstLoad = appData.movies.length === 0;

    setupWorkerListener();

    // Start initial data load immediately in the background if it's the first time.
    if (isFirstLoad) {
        console.log("First load detected. Starting initial data fetch in background.");
        dataWorker.postMessage({ command: 'initial-load' });
    }

    checkAutoLogin();
    
    setupDragAndDrop();
    setupSearchSuggestions();
    setupHeaderScrollBehavior();
    setupZoomToggle();

    const loadMoreBtn = document.getElementById('loadMoreBtn');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', loadMoreResults);
    }
    
    const fetchDataBtn = document.querySelector('.header-actions button[title="جلب البيانات"]');
    if(fetchDataBtn) {
        fetchDataBtn.setAttribute('onclick', 'syncAllData()');
    }
});

// --- Core Application Flow ---

async function checkAutoLogin() {
    const savedLogin = localStorage.getItem('app_login');
    if (savedLogin && appData.settings.loginPageEnabled) {
        try {
            const loginData = JSON.parse(savedLogin);
            appData.accessMode = loginData.accessMode;
            if (appData.accessMode === 'family') {
                appData.settings.familyMode = true;
            }
            await initializeApplication();
        } catch (e) {
            console.error("Corrupted auto-login data.", e);
            localStorage.removeItem('app_login');
            document.getElementById('loginPage').classList.remove('hidden');
        }
    } else if (!appData.settings.loginPageEnabled) {
        appData.accessMode = 'full';
        await initializeApplication();
    } else {
        document.getElementById('loginPage').classList.remove('hidden');
    }
}

async function checkPassword() {
    const password = document.getElementById('passwordInput').value;
    let loggedIn = false;

    if (password === appData.settings.fullPassword) {
        appData.accessMode = 'full';
        appData.settings.familyMode = false;
        localStorage.setItem('app_login', JSON.stringify({ accessMode: 'full' }));
        loggedIn = true;
    } else if (password === appData.settings.familyPassword) {
        appData.accessMode = 'family';
        appData.settings.familyMode = true;
        localStorage.setItem('app_login', JSON.stringify({ accessMode: 'family' }));
        loggedIn = true;
    }

    if (loggedIn) {
        await initializeApplication();
    } else {
        alert('كلمة المرور غير صحيحة');
    }
}

async function initializeApplication() {
    if (isInitialized) return;
    isInitialized = true;

    document.getElementById('loginPage').classList.add('hidden');
    document.getElementById('mainApp').classList.remove('hidden');

    if (appData.settings.familyMode) {
        document.body.classList.add('family-mode');
    } else {
        document.body.classList.remove('family-mode');
    }
    
    // Always populate and display whatever data is available.
    // If worker is still fetching, the 'done' message will trigger a re-render.
    populateSelects();
    updateCounters();
    displayMovies();
}

function logout() {
    localStorage.removeItem('app_login');
    location.reload();
}

// --- Data Management ---

function loadDataFromLocalStorage() {
    try {
        const savedData = localStorage.getItem('app_database');
        if (savedData) {
            const parsed = JSON.parse(savedData);
            appData.movies = parsed.movies_info || [];
            appData.settings = { ...appData.settings, ...(parsed.settings || {}) };
            appData.categoryTotalCounts = parsed.categoryTotalCounts || {};
        }
        console.log(`Loaded ${appData.movies.length} movies from localStorage.`);
    } catch (error) {
        console.error('Error loading data from localStorage:', error);
        localStorage.removeItem('app_database');
    }
}

function saveData() {
    try {
        const dataToSave = {
            movies_info: appData.movies,
            settings: appData.settings,
            categoryTotalCounts: appData.categoryTotalCounts,
            lastSaved: new Date().toISOString()
        };
        localStorage.setItem('app_database', JSON.stringify(dataToSave));
    } catch (error) {
        console.error('Error saving data:', error);
    }
}

function setupWorkerListener() {
    dataWorker = new Worker('worker.js');
    const loadingIndicator = document.getElementById('loadingIndicator');
    const progressFill = document.getElementById('loadingProgressFill');
    const progressText = document.getElementById('loadingProgressText');

    dataWorker.onmessage = function(e) {
        const { type, payload } = e.data;
        switch (type) {
            case 'manifest':
                console.log('WORKER EVENT: Received manifest', payload);
                appData.categoryTotalCounts = payload;
                updateCounters();
                break;
            case 'data':
                console.log(`WORKER EVENT: Received data payload with ${payload.movies.length} movies. isInitial: ${payload.isInitial}`);
                parseAndAddMovies(payload.movies, payload.isInitial);
                break;
            case 'settings':
                console.log('WORKER EVENT: Received settings', payload);
                appData.settings = { ...appData.settings, ...payload };
                break;
            case 'progress':
                loadingIndicator.classList.remove('hidden');
                progressFill.style.width = `${payload.progress}%`;
                progressText.textContent = payload.text;
                break;
            case 'done':
                console.log('WORKER EVENT: Done.');
                if(isInitialized) {
                    console.log('App is initialized, re-rendering view.');
                    populateSelects();
                    updateCounters();
                    displayMovies();
                    updateLoadMoreButton(); // Update the load more button state
                }
                saveData();
                setTimeout(() => loadingIndicator.classList.add('hidden'), 1500);
                break;
            case 'error':
                console.error('Error from worker:', payload);
                progressText.textContent = `فشل: ${payload}`;
                alert(`حدث خطأ فادح أثناء تحميل البيانات: ${payload}`);
                setTimeout(() => loadingIndicator.classList.add('hidden'), 3000);
                break;
        }
    };
    dataWorker.onerror = (e) => console.error('An error occurred in the worker:', e);
}

function syncAllData() {
    if (confirm('هل تريد مزامنة جميع البيانات من الملفات المصدر؟')) {
        dataWorker.postMessage({ command: 'full-sync' });
    }
}

function parseAndAddMovies(movies, isInitial = false) {
    console.log(`Parsing ${movies.length} movies. isInitial: ${isInitial}`);
    if (isInitial) {
        appData.movies = [];
    }
    const existingLinks = new Set(appData.movies.map(m => m.link));
    let newMoviesAdded = 0;
    movies.forEach(movie => {
        const movieData = {
            id: movie.id || movie.movies_id || `movie_${Date.now()}_${Math.random()}`.replace('.',''),
            title: movie.title || movie.movies_name || movie.series_name || movie.name || 'بدون عنوان',
            imageUrl: movie.imageUrl || movie.movies_img || movie.series_img || movie.img || 'public/placeholder.svg',
            link: movie.link || movie.movies_href || movie.series_href || movie.href || '#',
            category: movie.category || movie.movies_category || 'all',
            hidden: movie.hidden || movie.movies_hidden || false,
            site: extractSiteName(movie.link || movie.movies_href || movie.series_href || movie.href || ''),
            dateAdded: movie.dateAdded || movie.addedDate || new Date().toISOString(),
            isFavorite: movie.isFavorite || false
        };
        const allowDuplicate = sectionsAllowingDuplicates.includes(movieData.category);
        if (!existingLinks.has(movieData.link) || allowDuplicate) {
            appData.movies.push(movieData);
            existingLinks.add(movieData.link);
            newMoviesAdded++;
        }
    });
    console.log(`Finished parsing. Added ${newMoviesAdded} new movies. Total movies now: ${appData.movies.length}`);
}

async function exportToMultipleFiles() {
    const loadingIndicator = document.getElementById('loadingIndicator');
    const progressFill = document.getElementById('loadingProgressFill');
    const progressText = document.getElementById('loadingProgressText');
    loadingIndicator.classList.remove('hidden');
    progressFill.style.width = '0%';
    progressText.textContent = 'بدء عملية التصدير...';
    try {
        const allMovies = appData.movies;
        const categories = [...new Set(allMovies.map(m => m.category))];
        if (typeof JSZip === 'undefined') {
            alert('JSZip غير متوفر.');
            loadingIndicator.classList.add('hidden');
            return;
        }
        const zip = new JSZip();
        const chunksDir = zip.folder("database_chunks");
        const categoryTotalCounts = {};
        categories.forEach(category => {
            categoryTotalCounts[category] = allMovies.filter(m => m.category === category).length;
        });
        chunksDir.file('manifest.json', JSON.stringify(categoryTotalCounts, null, 2));
        progressText.textContent = 'تم إنشاء بيان العد...';
        progressFill.style.width = '5%';
        let initialMovies = [];
        categories.forEach(category => {
            const moviesInCategory = allMovies.filter(m => m.category === category);
            initialMovies = initialMovies.concat(moviesInCategory.slice(0, 200));
        });
        const appDb1 = { movies_info: initialMovies, settings: appData.settings };
        chunksDir.file('app_database1.json', JSON.stringify(appDb1, null, 2));
        progressText.textContent = 'تم إنشاء ملف البيانات الأولي...';
        progressFill.style.width = '10%';
        for (let i = 0; i < categories.length; i++) {
            const category = categories[i];
            const moviesInCategory = allMovies.filter(m => m.category === category);
            chunksDir.file(`${category}.json`, JSON.stringify({ movies_info: moviesInCategory }, null, 2));
            const progress = 10 + Math.round(((i + 1) / categories.length) * 70);
            progressFill.style.width = `${progress}%`;
            progressText.textContent = `جارٍ تجهيز ملف ${category}...`;
            await new Promise(resolve => setTimeout(resolve, 30));
        }
        progressText.textContent = 'جاري إنشاء أرشيف التصدير...';
        const blob = await zip.generateAsync({ type: 'blob' }, metadata => {
            const pct = Math.round(80 + (metadata.percent / 100) * 20);
            progressFill.style.width = `${pct}%`;
            progressText.textContent = `ضغط الأرشيف... ${Math.round(metadata.percent)}%`;
        });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `database_chunks_export_${new Date().toISOString().split('T')[0]}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
        progressFill.style.width = '100%';
        progressText.textContent = 'اكتمل التصدير!';
        setTimeout(() => loadingIndicator.classList.add('hidden'), 2000);
    } catch (error) {
        console.error('Error exporting to multiple files:', error);
        alert('حدث خطأ أثناء تصدير البيانات');
        loadingIndicator.classList.add('hidden');
    }
}

function extractSiteName(url) {
    try {
        return new URL(url).hostname.replace('www.', '');
    } catch {
        return 'unknown';
    }
}

const sectionsAllowingDuplicates = ['franchises', 'indian', 'horror', 'stars', 'selected1', 'selected2', 'favorites1', 'favorites2', 'selected_r', 'selected_s', 'selected_x', 'thursday_night'];

function isDuplicateMovie(link, category) {
    if (sectionsAllowingDuplicates.includes(category)) return false;
    return appData.movies.some(m => m.link === link && m.category === category);
}

function quickAddMovie() {
    const link = document.getElementById('quickAddLink').value.trim();
    const name = document.getElementById('quickAddName').value.trim();
    const category = document.getElementById('quickAddCategory').value;
    if (!link || !category) return alert('الرجاء إدخال رابط الفيلم واختيار القسم');
    if (isDuplicateMovie(link, category)) return alert('هذا الفيلم موجود بالفعل في هذا القسم');
    const movie = { id: `movie_${Date.now()}`, title: name || 'فيلم بدون عنوان', imageUrl: 'public/placeholder.svg', link, category, hidden: false, site: extractSiteName(link), dateAdded: new Date().toISOString(), isFavorite: false };
    appData.movies.push(movie);
    saveData();
    updateCounters();
    if (appData.currentSection === category || appData.currentSection === 'all') displayMovies();
    document.getElementById('quickAddLink').value = '';
    document.getElementById('quickAddName').value = '';
    alert('تم إضافة الفيلم بنجاح');
}

function searchGoogle() {
    const query = document.getElementById('searchInput').value.trim();
    if (query) window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, '_blank');
}

function searchYandex() {
    const query = document.getElementById('searchInput').value.trim();
    if (query) window.open(`https://yandex.com/search/?text=${encodeURIComponent(query)}`, '_blank');
}

function setupSearchSuggestions() { /* Placeholder */ }

function displayMovies() {
    const container = document.getElementById('moviesContainer');
    let moviesToShow = appData.movies.filter(movie => {
        if (appData.settings.familyMode && (movie.category.startsWith('r') || movie.category.startsWith('s') || movie.category.startsWith('x'))) return false;
        if (movie.hidden) return false;
        if (appData.currentSection === 'all') return true;
        return movie.category === appData.currentSection;
    });
    console.log(`Displaying movies. Current section: ${appData.currentSection}. Total movies to show in section: ${moviesToShow.length}`);
    container.innerHTML = '';
    const sortBy = document.getElementById('sortBy').value;
    const siteSort = document.getElementById('siteSort').value;
    if (sortBy === 'site' && siteSort) {
        moviesToShow = moviesToShow.filter(movie => movie.site === siteSort);
    }
    moviesToShow = sortMovies(moviesToShow, sortBy);
    const startIndex = (appData.currentPage - 1) * appData.itemsPerPage;
    const paginatedMovies = moviesToShow.slice(startIndex, startIndex + appData.itemsPerPage);
    paginatedMovies.forEach((movie, index) => {
        container.appendChild(createMovieCard(movie, startIndex + index + 1));
    });
    updatePagination(moviesToShow.length);
    updateLoadMoreButton();
}

function createMovieCard(movie, index) {
    const card = document.createElement('div');
    card.className = 'movie-card';
    card.innerHTML = `
        <div class="movie-poster-container">
            <img src="${movie.imageUrl}" alt="${movie.title}" class="movie-poster" onerror="this.onerror=null;this.src='public/placeholder.svg';">
            <span class="movie-index">${index}</span>
            <div class="movie-title-overlay">
                <h3 class="movie-title" title="${movie.title}">${movie.title}</h3>
            </div>
        </div>
        <div class="movie-info">
            <div class="movie-actions">
                <button class="btn-favorite ${movie.isFavorite ? 'active' : ''}" onclick="toggleFavorite('${movie.id}', event)" title="إضافة للمفضلة">⭐</button>
                <span class="movie-site" title="${movie.site}">${movie.site}</span>
                <button class="btn-edit" onclick="openEditModal('${movie.id}', event)" title="تعديل">⋮</button>
            </div>
        </div>
    `;
    card.querySelector('.movie-title').addEventListener('mouseup', e => {
        e.stopPropagation();
        const selectedText = window.getSelection().toString().trim();
        if (selectedText) navigator.clipboard.writeText(selectedText).catch(err => console.error('فشل النسخ:', err));
    });
    card.addEventListener('click', e => {
        if (!e.target.closest('.movie-actions') && !e.target.closest('.movie-title')) {
            window.open(movie.link, '_blank');
        }
    });
    return card;
}

function sortMovies(movies, sortBy) {
    const sorted = [...movies];
    switch (sortBy) {
        case 'date_asc': return sorted.sort((a, b) => new Date(a.dateAdded) - new Date(b.dateAdded));
        case 'date_desc': return sorted.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded));
        case 'name_asc': return sorted.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
        case 'name_desc': return sorted.sort((a, b) => b.title.localeCompare(a.title, 'ar'));
        case 'site': return sorted.sort((a, b) => a.site.localeCompare(b.site));
        default: return sorted.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded));
    }
}

function handleSortChange() {
    const sortBy = document.getElementById('sortBy').value;
    const siteSortContainer = document.getElementById('siteSortContainer');
    if (sortBy === 'site') {
        populateSiteSort();
        siteSortContainer.classList.remove('hidden');
    } else {
        siteSortContainer.classList.add('hidden');
    }
    appData.currentPage = 1;
    displayMovies();
}

function populateSiteSort() {
    const siteSortSelect = document.getElementById('siteSort');
    const moviesInCurrentSection = appData.movies.filter(movie => {
        if (appData.settings.familyMode && (movie.category.startsWith('r') || movie.category.startsWith('s') || movie.category.startsWith('x'))) return false;
        if (movie.hidden) return false;
        if (appData.currentSection === 'all') return true;
        return movie.category === appData.currentSection;
    });
    const sites = [...new Set(moviesInCurrentSection.map(m => m.site))].sort();
    siteSortSelect.innerHTML = '<option value="">كل المواقع</option>';
    sites.forEach(site => {
        const option = document.createElement('option');
        option.value = site;
        option.textContent = `${site} (${moviesInCurrentSection.filter(m => m.site === site).length})`;
        siteSortSelect.appendChild(option);
    });
}

function showSection(section, event) {
    appData.currentSection = section;
    appData.currentPage = 1;
    document.querySelectorAll('.section-btn, .category-menu-btn').forEach(btn => btn.classList.remove('active'));
    if (event) {
        const clickedButton = event.target.closest('.section-btn, .category-menu-btn');
        if (clickedButton) {
            clickedButton.classList.add('active');
            const sectionTitleEl = document.getElementById('sectionTitle');
            if (sectionTitleEl) {
                const buttonClone = clickedButton.cloneNode(true);
                const counterSpan = buttonClone.querySelector('.counter');
                if (counterSpan) counterSpan.remove();
                sectionTitleEl.textContent = buttonClone.textContent.trim();
            }
        }
    }
    document.querySelectorAll('.sections-dropdown').forEach(dd => dd.classList.add('hidden'));
    displayMovies();
    const moviesContainer = document.getElementById('moviesContainer');
    if (moviesContainer) moviesContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateCounters() {
    const allMovies = appData.movies.filter(m => !m.hidden);
    const familyMode = appData.settings.familyMode;
    const currentCounts = {};
    const allCategories = new Set(Object.keys(appData.categoryTotalCounts).concat(appData.movies.map(m => m.category)));
    allCategories.forEach(section => {
        currentCounts[section] = allMovies.filter(m => m.category === section).length;
    });
    currentCounts['all'] = allMovies.filter(m => !(familyMode && (m.category.startsWith('r') || m.category.startsWith('s') || m.category.startsWith('x')))).length;

    // Calculate total count for all sections
    let totalAllCount = 0;
    for (const section in appData.categoryTotalCounts) {
        if (section !== 'all' && !(familyMode && (section.startsWith('r') || section.startsWith('s') || section.startsWith('x')))) {
            totalAllCount += appData.categoryTotalCounts[section] || 0;
        }
    }

    for (const section in currentCounts) {
        const counter = document.getElementById(`counter-${section}`);
        if (counter) {
            let total, percentage;
            // Only show the current count
            counter.textContent = `${currentCounts[section]}`;
        }
    }
}

function toggleFavorite(movieId, event) {
    event.stopPropagation();
    const movie = appData.movies.find(m => m.id === movieId);
    if (!movie) return;
    const generalMainSections = ['old_arabic', 'new_arabic', 'series', 'foreign1', 'foreign2', 'foreign3', 'franchises', 'indian', 'asian', 'horror', 'stars', 'various'];
    const r_sections = ['r1', 'r2'];
    const s_sections = ['s1', 's2'];
    const x_sections = ['x1', 'xsites'];
    let subsectionOptions = [];
    if (generalMainSections.includes(movie.category)) {
        subsectionOptions = [ { value: 'selected1', label: 'أفلام مختارة 1' }, { value: 'selected2', label: 'أفلام مختارة 2' }, { value: 'favorites1', label: 'المفضلة 1' }, { value: 'favorites2', label: 'المفضلة 2' } ];
    } else if (r_sections.includes(movie.category)) {
        subsectionOptions = [ { value: 'selected_r', label: 'أفلام مختارة R' }, { value: 'thursday_night', label: 'ليلة الخميس' } ];
    } else if (s_sections.includes(movie.category)) {
        subsectionOptions = [ { value: 'selected_s', label: 'أفلام مختارة S' }, { value: 'thursday_night', label: 'ليلة الخميس' } ];
    } else if (x_sections.includes(movie.category)) {
        subsectionOptions = [ { value: 'selected_x', label: 'أفلام مختارة X' }, { value: 'thursday_night', label: 'ليلة الخميس' } ];
    } else {
        movie.isFavorite = !movie.isFavorite;
        saveData();
        displayMovies();
        return;
    }
    const dialog = document.createElement('div');
    dialog.className = 'favorite-dialog';
    dialog.onclick = () => dialog.remove();
    dialog.innerHTML = `
        <div class="favorite-dialog-content" onclick="event.stopPropagation()">
            <h3>اختر القسم الفرعي لإضافة نسخة إليه</h3>
            <div class="subsection-options">${subsectionOptions.map(opt => `<button class="subsection-btn" data-value="${opt.value}">${opt.label}</button>`).join('')}</div>
            <button class="btn-cancel" onclick="this.closest('.favorite-dialog').remove()">إلغاء</button>
        </div>
    `;
    document.body.appendChild(dialog);
    dialog.querySelectorAll('.subsection-btn').forEach(btn => {
        btn.onclick = () => {
            const targetCategory = btn.dataset.value;
            const favoriteMovie = { ...movie, id: 'fav-' + Date.now(), category: targetCategory, isFavorite: true, dateAdded: new Date().toISOString() };
            appData.movies.push(favoriteMovie);
            movie.isFavorite = true;
            saveData();
            updateCounters();
            displayMovies();
            dialog.remove();
            alert(`تمت إضافة نسخة من الفيلم إلى قسم "${btn.textContent}"`);
        };
    });
}

function openEditModal(movieId, event) {
    event.stopPropagation();
    const movie = appData.movies.find(m => m.id === movieId);
    if (!movie) return;
    document.getElementById('editMovieId').value = movie.id;
    document.getElementById('editMovieName').value = movie.title;
    document.getElementById('editMovieLink').value = movie.link;
    document.getElementById('editMovieImage').value = movie.imageUrl;
    const categorySelect = document.getElementById('editMovieCategory');
    populateCategorySelect(categorySelect, true);
    categorySelect.value = movie.category;

    const editModal = document.getElementById('editModal');
    editModal.classList.remove('hidden');

    // Prevent clicks on the modal from affecting dropdown menus
    editModal.addEventListener('mousedown', function(e) {
        e.stopPropagation();
    });
}

function closeEditModal() { 
    const editModal = document.getElementById('editModal');
    editModal.classList.add('hidden'); 
}

function saveMovieEdit() {
    const movieId = document.getElementById('editMovieId').value;
    const movie = appData.movies.find(m => m.id === movieId);
    if (movie) {
        movie.title = document.getElementById('editMovieName').value;
        movie.link = document.getElementById('editMovieLink').value;
        movie.imageUrl = document.getElementById('editMovieImage').value;
        movie.category = document.getElementById('editMovieCategory').value;
        movie.site = extractSiteName(movie.link);
        saveData();
        updateCounters();
        displayMovies();
        closeEditModal();
    }
}

function deleteMovie() {
    const movieId = document.getElementById('editMovieId').value;
    if (confirm('هل أنت متأكد من حذف هذا الفيلم؟')) {
        appData.movies = appData.movies.filter(m => m.id !== movieId);
        saveData();
        updateCounters();
        displayMovies();
        closeEditModal();
    }
}

function updatePagination(totalItems) {
    const paginationContainer = document.getElementById('pagination');
    const pageNumbers = document.getElementById('pageNumbers');
    if (!paginationContainer || !pageNumbers) return;
    const totalPages = Math.ceil(totalItems / appData.itemsPerPage);
    pageNumbers.innerHTML = '';
    if (totalPages <= 1) {
        paginationContainer.classList.add('hidden');
        return;
    }
    paginationContainer.classList.remove('hidden');
    let startPage = Math.max(1, appData.currentPage - 4);
    let endPage = Math.min(totalPages, appData.currentPage + 5);
    if (endPage - startPage < 9) {
        if (startPage === 1) endPage = Math.min(totalPages, startPage + 9);
        else startPage = Math.max(1, endPage - 9);
    }
    for (let i = startPage; i <= endPage; i++) {
        const btn = document.createElement('button');
        btn.className = `btn-page ${i === appData.currentPage ? 'active' : ''}`;
        btn.textContent = i;
        btn.onclick = () => changePage(i);
        pageNumbers.appendChild(btn);
    }
    document.getElementById('prevPage').disabled = appData.currentPage === 1;
    document.getElementById('nextPage').disabled = appData.currentPage === totalPages;
    document.getElementById('lastPage').disabled = appData.currentPage === totalPages;
}

function changePage(direction) {
    const totalItems = appData.movies.filter(m => !(appData.settings.familyMode && (m.category.startsWith('r') || m.category.startsWith('s') || m.category.startsWith('x'))) && !m.hidden && (appData.currentSection === 'all' || m.category === appData.currentSection)).length;
    const totalPages = Math.ceil(totalItems / appData.itemsPerPage);
    if (direction === 'prev') appData.currentPage = Math.max(1, appData.currentPage - 1);
    else if (direction === 'next') appData.currentPage = Math.min(totalPages, appData.currentPage + 1);
    else if (direction === 'last') appData.currentPage = totalPages;
    else if (typeof direction === 'number') appData.currentPage = direction;
    displayMovies();

    const moviesContainer = document.getElementById('moviesContainer');
    const header = document.querySelector('.app-header');
    if (moviesContainer && header) {
        const headerHeight = header.offsetHeight;
        const containerTop = moviesContainer.getBoundingClientRect().top + window.pageYOffset;
        
        window.scrollTo({
            top: containerTop - headerHeight,
            behavior: 'smooth'
        });
    }
}

function changeZoom(delta) {
    appData.zoomLevel = Math.max(50, Math.min(500, appData.zoomLevel + delta));
    document.getElementById('zoomLevel').textContent = `${appData.zoomLevel}%`;
    document.documentElement.style.setProperty('--zoom-level', appData.zoomLevel / 100);
}

function setupZoomToggle() {
    const zoomToggle = document.getElementById('zoomToggle');
    const zoomControl = document.querySelector('.zoom-control');
    if(zoomToggle && zoomControl) zoomToggle.addEventListener('click', () => zoomControl.classList.toggle('visible'));
}

function toggleControlPanel() {
    const panel = document.getElementById('controlPanel');
    if (!panel.classList.contains('hidden')) {
        panel.classList.add('hidden');
        return;
    }

    const password = prompt('الرجاء إدخال كلمة مرور لوحة التحكم:');
    if (password === appData.settings.fullPassword) {
        panel.classList.remove('hidden');
        populateSelects(true);
        updateHiddenSitesList();

        // Store reference to panel for later use
        window.activeControlPanel = panel;

        // Prevent clicks on the panel from affecting dropdown menus
        panel.addEventListener('mousedown', function(e) {
            e.stopPropagation();
        });

        // Prevent panel from being closed by clicking outside
        // but don't interfere with dropdown menus
        const closePanelHandler = function(e) {
            // Don't close if clicking inside the panel
            if (panel.contains(e.target)) {
                return;
            }

            // Check if clicking on a category dropdown button
            if (e.target.closest('.category-menu-btn')) {
                return;
            }

            // Close the panel
            panel.classList.add('hidden');
            document.removeEventListener('mousedown', closePanelHandler);
            window.activeControlPanel = null;
        };

        // Add a small delay to prevent immediate closing
        setTimeout(() => {
            document.addEventListener('mousedown', closePanelHandler);
        }, 100);

        // Initialize the first tab
        switchTab('protection');
    } else if (password) {
        alert('كلمة المرور غير صحيحة');
    }
}

function switchTab(tabName, event) {
    if (event) {
        event.stopPropagation();
    }

    // Remove active class from all tabs and panes
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(pane => {
        pane.classList.remove('active');
        // Force reflow to restart animation
        void pane.offsetWidth;
    });

    // Find the clicked tab button and add active class
    const clickedTab = document.querySelector(`.tab-btn[onclick*="switchTab('${tabName}')"]`);
    if (clickedTab) {
        clickedTab.classList.add('active');
    }

    // Add active class to corresponding pane with a small delay for animation
    const targetPane = document.getElementById(tabName + 'Tab');
    if (targetPane) {
        // Use setTimeout to ensure the animation works properly
        setTimeout(() => {
            targetPane.classList.add('active');

            // Initialize specific tab content if needed
            if (tabName === 'manageSections') {
                populateSelects(true);
            } else if (tabName === 'manageSites') {
                filterSites();
            }
        }, 10);
    }

    // Return false to prevent any default action
    return false;
}

function changePassword(type) {
    const input = document.getElementById(type === 'full' ? 'newFullPassword' : 'newFamilyPassword');
    const newPassword = input.value;
    if (!newPassword || newPassword.length < 4) return alert('الرجاء إدخال كلمة مرور جديدة (4 أحرف على الأقل)');
    appData.settings[type === 'full' ? 'fullPassword' : 'familyPassword'] = newPassword;
    saveData();
    alert('تم تغيير كلمة المرور بنجاح');
    input.value = '';
}

function toggleLoginPage() {
    appData.settings.loginPageEnabled = document.getElementById('loginPageToggle').checked;
    saveData();
}

function toggleFamilyMode() {
    appData.settings.familyMode = document.getElementById('familyModeToggle').checked;
    saveData();
    alert('تم تغيير وضع العائلة. سيتم تطبيق التغييرات عند إعادة تحميل الصفحة.');
    location.reload();
}

function exportAllData() {
    const dataToExport = { movies_info: appData.movies, settings: appData.settings, exportDate: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `app_database_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
}

async function importAllData(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            parseAndAddMovies(data.movies_info || data.movies || [], true);
            if (data.settings) appData.settings = { ...appData.settings, ...data.settings };
            saveData();
            updateCounters();
            displayMovies();
            alert(`اكتمل الاستيراد بنجاح.`);
        } catch (error) {
            alert('خطأ في قراءة الملف: ' + error.message);
        }
    };
    reader.readAsText(file);
}

function deleteAllData() {
    if (confirm('هل أنت متأكد من حذف جميع البيانات؟') && confirm('تأكيد نهائي: سيتم حذف جميع الأفلام والإعدادات!')) {
        appData.movies = [];
        appData.categoryTotalCounts = {};
        saveData();
        updateCounters();
        displayMovies();
        alert('تم حذف جميع البيانات');
    }
}

function setupDragAndDrop() {
    const quickAddLink = document.getElementById('quickAddLink');
    quickAddLink.addEventListener('dragover', e => { e.preventDefault(); quickAddLink.style.borderColor = 'var(--accent-primary)'; });
    quickAddLink.addEventListener('dragleave', () => quickAddLink.style.borderColor = '');
    quickAddLink.addEventListener('drop', e => {
        e.preventDefault();
        quickAddLink.style.borderColor = '';
        const text = e.dataTransfer.getData('text/plain');
        if (text && text.startsWith('http')) quickAddLink.value = text;
    });
}

function toggleCategoryDropdown(categoryId, event) {
    event.stopPropagation();
    const dropdown = document.getElementById(categoryId);

    // Always allow toggling dropdowns regardless of control panel state
    document.querySelectorAll('.sections-dropdown').forEach(dd => {
        if (dd.id !== categoryId) dd.classList.add('hidden');
    });
    dropdown.classList.toggle('hidden');
    if (!dropdown.classList.contains('hidden')) {
        setTimeout(() => {
            dropdown.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 50);

        // Store reference to this dropdown
        window.activeDropdown = dropdown;

        // Use mousedown instead of click to catch events earlier
        const clickOutsideHandler = (e) => {
            // Check if clicking on control panel
            const controlPanel = window.activeControlPanel;
            if (controlPanel && !controlPanel.classList.contains('hidden') && controlPanel.contains(e.target)) {
                return;
            }

            // Check if clicking on another category button
            if (e.target.closest('.category-menu-btn') && !e.target.closest('.category-menu-btn').getAttribute('onclick').includes(categoryId)) {
                return;
            }

            // Check if clicking outside this dropdown
            if (!dropdown.contains(e.target) && !e.target.closest('.category-menu-btn')) {
                dropdown.classList.add('hidden');
                document.removeEventListener('mousedown', clickOutsideHandler);
                window.activeDropdown = null;
            }
        };
        document.addEventListener('mousedown', clickOutsideHandler);
    }
}

function setupHeaderScrollBehavior() {
    const header = document.querySelector('.app-header');
    window.addEventListener('scroll', () => {
        const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
        // Hide header when scrolled down, show when at the top.
        header.style.transform = (scrollTop > 50) ? 'translateY(-100%)' : 'translateY(0)';
    });
}

function loadMoreResults() {
    const category = appData.currentSection;
    if (!category || category === 'all') return;

    // Always try to load data from the category file in database_chunks
    // This will fetch the complete category data and merge with existing data
    console.log(`Loading more data for category: ${category}`);
    dataWorker.postMessage({ command: 'load-category', payload: category });

    // Update the load more button immediately to show loading state
    const loadMoreBtn = document.getElementById('loadMoreBtn');
    if (loadMoreBtn) {
        loadMoreBtn.disabled = true;
        loadMoreBtn.textContent = 'جاري التحميل...';
    }
}

function updateLoadMoreButton() {
    const loadMoreContainer = document.getElementById('loadMoreContainer');
    const loadMoreBtn = document.getElementById('loadMoreBtn');
    const loadMoreCounter = document.getElementById('loadMoreCounter');
    const category = appData.currentSection;
    if (!loadMoreContainer || !loadMoreBtn || !loadMoreCounter) return;
    if (!category || category === 'all') {
        loadMoreContainer.style.display = 'none';
        return;
    }
    const currentCount = appData.movies.filter(m => m.category === category).length;
    const totalCount = appData.categoryTotalCounts[category] || 0;
    loadMoreCounter.textContent = `${currentCount}`;

    // Always show the load more button and counter for all categories except 'all'
    loadMoreContainer.style.display = 'flex';

    // Always use the same button text and enable the button
    loadMoreBtn.disabled = false;
    loadMoreBtn.textContent = 'تحميل المزيد من البيانات';
}

function populateSelects(forControlPanel = false) {
    const allCategories = [
        { value: 'old_arabic', label: 'الأفلام العربية القديمة' }, { value: 'new_arabic', label: 'الأفلام العربية الجديدة' },
        { value: 'series', label: 'المسلسلات' }, { value: 'foreign1', label: 'الأفلام الأجنبية 1' },
        { value: 'foreign2', label: 'الأفلام الأجنبية 2' }, { value: 'foreign3', label: 'الأفلام الأجنبية 3' },
        { value: 'franchises', label: 'سلاسل الأفلام' }, { value: 'indian', label: 'الأفلام الهندية' },
        { value: 'asian', label: 'الأفلام الآسيوية' }, { value: 'horror', label: 'أفلام الرعب' },
        { value: 'stars', label: 'أفلام النجوم' }, { value: 'various', label: 'الأفلام المتنوعة' },
        { value: 'selected1', label: 'أفلام مختارة 1' }, { value: 'selected2', label: 'أفلام مختارة 2' },
        { value: 'favorites1', label: 'المفضلة 1' }, { value: 'favorites2', label: 'المفضلة 2' },
        { value: 'r1', label: 'أفلام R1' }, { value: 'r2', label: 'أفلام R2' },
        { value: 's1', label: 'أفلام S1' }, { value: 's2', label: 'أفلام S2' },
        { value: 'x1', label: 'أفلام X1' }, { value: 'xsites', label: 'X SITES' },
        { value: 'selected_r', label: 'أفلام مختارة R' }, { value: 'selected_s', label: 'أفلام مختارة S' },
        { value: 'selected_x', label: 'أفلام مختارة X' }, { value: 'thursday_night', label: 'ليلة الخميس' }
    ];

    const categories = appData.accessMode === 'full' ? allCategories : allCategories.filter(c => !c.value.match(/^(r|s|x)/));

    const selects = forControlPanel 
        ? ['bulkAddSection', 'manualMovieSection', 'selectedSection', 'targetSection', 'targetSectionForSite']
        : ['quickAddCategory'];

    selects.forEach(selectId => {
        const select = document.getElementById(selectId);
        if (select) {
            const currentValue = select.value;
            select.innerHTML = '<option value="">اختر القسم</option>';
            categories.forEach(cat => {
                const option = document.createElement('option');
                option.value = cat.value;
                option.textContent = cat.label;
                select.appendChild(option);
            });
            select.value = currentValue;
        }
    });
    
    if (forControlPanel) {
        // Call filterSites to populate the site select with search functionality
        filterSites();

        // Restore the previously selected value if it exists
        const siteSelect = document.getElementById('selectedSite');
        if (siteSelect && siteSelect.dataset.previousValue) {
            siteSelect.value = siteSelect.dataset.previousValue;
        }

        // Store the current value for future restoration
        if (siteSelect) {
            siteSelect.dataset.previousValue = siteSelect.value;
        }
    }
}

function populateCategorySelect(select, includeSpecial = false) {
    const allCategories = [
        { value: 'old_arabic', label: 'الأفلام العربية القديمة' }, { value: 'new_arabic', label: 'الأفلام العربية الجديدة' },
        { value: 'series', label: 'المسلسلات' }, { value: 'foreign1', label: 'الأفلام الأجنبية 1' },
        { value: 'foreign2', label: 'الأفلام الأجنبية 2' }, { value: 'foreign3', label: 'الأفلام الأجنبية 3' },
        { value: 'franchises', label: 'سلاسل الأفلام' }, { value: 'indian', label: 'الأفلام الهندية' },
        { value: 'asian', label: 'الأفلام الآسيوية' }, { value: 'horror', label: 'أفلام الرعب' },
        { value: 'stars', label: 'أفلام النجوم' }, { value: 'various', label: 'الأفلام المتنوعة' },
        { value: 'selected1', label: 'أفلام مختارة 1' }, { value: 'selected2', label: 'أفلام مختارة 2' },
        { value: 'favorites1', label: 'المفضلة 1' }, { value: 'favorites2', label: 'المفضلة 2' }
    ];
    if (includeSpecial) {
         allCategories.push(
            { value: 'r1', label: 'أفلام R1' }, { value: 'r2', label: 'أفلام R2' },
            { value: 's1', label: 'أفلام S1' }, { value: 's2', label: 'أفلام S2' },
            { value: 'x1', label: 'أفلام X1' }, { value: 'xsites', label: 'X SITES' },
            { value: 'selected_r', label: 'أفلام مختارة R' }, { value: 'selected_s', label: 'أفلام مختارة S' },
            { value: 'selected_x', label: 'أفلام مختارة X' }, { value: 'thursday_night', label: 'ليلة الخميس' }
        );
    }
    select.innerHTML = '';
    allCategories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat.value;
        option.textContent = cat.label;
        select.appendChild(option);
    });
}

function showSectionInfo() {
    const section = document.getElementById('selectedSection').value;
    const sectionInfoEl = document.getElementById('sectionInfo');
    if (!section) {
        sectionInfoEl.textContent = '';
        return;
    }
    const count = appData.movies.filter(m => m.category === section && !m.hidden).length;
    const totalCount = appData.categoryTotalCounts[section] || 0;
    sectionInfoEl.textContent = `يحتوي هذا القسم على ${count} فيلم (من أصل ${totalCount} فيلم)`;
}

function moveMovies() {
    const fromSection = document.getElementById('selectedSection').value;
    const toSection = document.getElementById('targetSection').value;
    if (!fromSection || !toSection || fromSection === toSection) return alert('الرجاء اختيار قسم مصدر وقسم هدف مختلفين');
    let count = 0;
    appData.movies.forEach(movie => {
        if (movie.category === fromSection) {
            movie.category = toSection;
            count++;
        }
    });
    saveData();
    updateCounters();
    displayMovies();
    alert(`تم نقل ${count} فيلم من قسم ${fromSection} إلى قسم ${toSection}`);
}

function deleteSectionMovies() {
    const section = document.getElementById('selectedSection').value;
    if (!section) return alert('الرجاء اختيار القسم');
    if (confirm(`هل أنت متأكد من حذف جميع الأفلام في قسم ${section}؟`)) {
        appData.movies = appData.movies.filter(m => m.category !== section);
        saveData();
        updateCounters();
        displayMovies();
        alert('تم حذف الأفلام بنجاح');
    }
}

function exportSection() {
    const section = document.getElementById('selectedSection').value;
    if (!section) return alert('الرجاء اختيار القسم');
    const movies = appData.movies.filter(m => m.category === section);
    const dataToExport = { movies_info: movies };
    const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `section_${section}_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
}

function importSection(event) {
    const file = event.target.files[0];
    const section = document.getElementById('selectedSection').value;
    if (!file || !section) return alert('الرجاء اختيار الملف والقسم');
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            const movies = data.movies_info || [];
            let addedCount = 0;
            movies.forEach(movie => {
                const movieLink = movie.movies_href || '#';
                if (!isDuplicateMovie(movieLink, section)) {
                    movie.category = section;
                    appData.movies.push(movie);
                    addedCount++;
                }
            });
            saveData();
            updateCounters();
            displayMovies();
            alert(`تم استيراد ${addedCount} فيلم (تم تجاهل ${movies.length - addedCount} فيلم مكرر)`);
        } catch (error) {
            alert('خطأ في قراءة الملف');
        }
    };
    reader.readAsText(file);
}

function cleanTitles() {
    const words = document.getElementById('wordsToRemove').value.split(',').map(w => w.trim()).filter(w => w);
    const section = document.getElementById('selectedSection').value;
    if (!section || words.length === 0) return alert('الرجاء اختيار القسم وإدخال الكلمات المراد حذفها');
    let count = 0;
    appData.movies.forEach(movie => {
        if (movie.category === section) {
            let originalTitle = movie.title;
            words.forEach(word => {
                movie.title = movie.title.replace(new RegExp(word, 'gi'), '').trim();
            });
            if (originalTitle !== movie.title) count++;
        }
    });
    saveData();
    displayMovies();
    alert(`تم تنظيف عناوين ${count} فيلم`);
}

function showSiteInfo() {
    const site = document.getElementById('selectedSite').value;
    const siteInfoEl = document.getElementById('siteInfo');
    if (!site) {
        siteInfoEl.innerHTML = '';
        return;
    }
    const movies = appData.movies.filter(m => m.site === site && !m.hidden);
    const sections = [...new Set(movies.map(m => m.category))];
    const categoryLabels = {
        'old_arabic': 'الأفلام العربية القديمة',
        'new_arabic': 'الأفلام العربية الجديدة',
        'series': 'المسلسلات',
        'foreign1': 'الأفلام الأجنبية 1',
        'foreign2': 'الأفلام الأجنبية 2',
        'foreign3': 'الأفلام الأجنبية 3',
        'franchises': 'سلاسل الأفلام',
        'indian': 'الأفلام الهندية',
        'asian': 'الأفلام الآسيوية',
        'horror': 'أفلام الرعب',
        'stars': 'أفلام النجوم',
        'various': 'الأفلام المتنوعة',
        'selected1': 'أفلام مختارة 1',
        'selected2': 'أفلام مختارة 2',
        'favorites1': 'المفضلة 1',
        'favorites2': 'المفضلة 2',
        'r1': 'أفلام R1',
        'r2': 'أفلام R2',
        's1': 'أفلام S1',
        's2': 'أفلام S2',
        'x1': 'أفلام X1',
        'xsites': 'X SITES',
        'selected_r': 'أفلام مختارة R',
        'selected_s': 'أفلام مختارة S',
        'selected_x': 'أفلام مختارة X',
        'thursday_night': 'ليلة الخميس'
    };

    const sectionNames = sections.map(section => categoryLabels[section] || section).join(', ');
    siteInfoEl.innerHTML = `يحتوي هذا الموقع على ${movies.length} فيلم<br>موجود في الأقسام: ${sectionNames || 'لا يوجد'}`;
}

function filterSites() {
    const searchInput = document.getElementById('siteSearchInput').value.toLowerCase().trim();
    const siteSelect = document.getElementById('selectedSite');
    const allSites = [...new Set(appData.movies.map(m => m.site))].sort();

    // Clear current options
    siteSelect.innerHTML = '<option value="">اختر الموقع</option>';

    // Filter sites based on search input
    const filteredSites = searchInput 
        ? allSites.filter(site => site.toLowerCase().includes(searchInput))
        : allSites;

    // Add filtered sites to select
    filteredSites.forEach(site => {
        const option = document.createElement('option');
        option.value = site;
        option.textContent = site;
        siteSelect.appendChild(option);
    });

    // If only one site matches, select it automatically
    if (filteredSites.length === 1) {
        siteSelect.value = filteredSites[0];
        showSiteInfo();
    }
}

function hideSiteMovies() {
    const site = document.getElementById('selectedSite').value;
    if (!site) return;
    appData.movies.forEach(movie => { if (movie.site === site) movie.hidden = true; });
    saveData();
    updateCounters();
    displayMovies();
    updateHiddenSitesList();
    alert('تم إخفاء أفلام الموقع');
}

function showSiteMovies() {
    const site = document.getElementById('selectedSite').value;
    if (!site) return;
    appData.movies.forEach(movie => { if (movie.site === site) movie.hidden = false; });
    saveData();
    updateCounters();
    displayMovies();
    updateHiddenSitesList();
    alert('تم إظهار أفلام الموقع');
}

function deleteSiteMovies() {
    const site = document.getElementById('selectedSite').value;
    if (!site) return;
    if (confirm(`هل أنت متأكد من حذف جميع أفلام ${site}؟`)) {
        appData.movies = appData.movies.filter(m => m.site !== site);
        saveData();
        updateCounters();
        displayMovies();
        populateSelects(true);
        alert('تم حذف أفلام الموقع');
    }
}

function moveSiteMovies() {
    const site = document.getElementById('selectedSite').value;
    const toSection = document.getElementById('targetSectionForSite').value;
    if (!site || !toSection) return alert('الرجاء اختيار الموقع والقسم الهدف');
    let count = 0;
    appData.movies.forEach(movie => {
        if (movie.site === site) {
            movie.category = toSection;
            count++;
        }
    });
    saveData();
    updateCounters();
    displayMovies();
    alert(`تم نقل ${count} فيلم`);
}

function updateHiddenSitesList() {
    const hiddenSites = [...new Set(appData.movies.filter(m => m.hidden).map(m => m.site))];
    const container = document.getElementById('hiddenSitesList');
    container.innerHTML = '';
    hiddenSites.forEach(site => {
        const siteDiv = document.createElement('div');
        siteDiv.className = 'hidden-site-item';
        const movies = appData.movies.filter(m => m.site === site && m.hidden).slice(0, 5);
        const buttons = movies.map((movie, i) => `<button onclick="window.open('${movie.link}', '_blank')" class="btn-secondary">▶ ${i + 1}</button>`).join('');
        siteDiv.innerHTML = `<strong>${site}</strong> (${appData.movies.filter(m => m.site === site && m.hidden).length} فيلم)<div class="test-buttons">${buttons}</div>`;
        container.appendChild(siteDiv);
    });
}

function restoreAllHidden() {
    appData.movies.forEach(movie => { movie.hidden = false; });
    saveData();
    updateCounters();
    displayMovies();
    updateHiddenSitesList();
    alert('تم استعادة جميع الأفلام المخفية');
}

function exportSubsections(type) {
    const subsections = type === 'general' ? ['selected1', 'selected2', 'favorites1', 'favorites2'] : ['selected_r', 'selected_s', 'selected_x', 'thursday_night'];
    const movies = appData.movies.filter(m => subsections.includes(m.category));
    const dataToExport = { movies_info: movies };
    const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `subsections_${type}_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
}

function importSubsections(type, event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            const movies = data.movies_info || [];
            parseAndAddMovies(movies);
            saveData();
            updateCounters();
            displayMovies();
            alert(`اكتمل استيراد الأقسام الفرعية.`);
        } catch (error) {
            alert('خطأ في قراءة الملف');
        }
    };
    reader.readAsText(file);
}

async function bulkAddMovies() {
    const files = document.getElementById('bulkAddFile').files;
    const section = document.getElementById('bulkAddSection').value;
    if (files.length === 0 || !section) return alert('الرجاء اختيار ملف JSON (أو عدة ملفات) والقسم');
    let totalAdded = 0;
    for (let file of files) {
        const reader = new FileReader();
        await new Promise((resolve) => {
            reader.onload = (e) => {
                try {
                    const data = JSON.parse(e.target.result);
                    const movies = data.movies_info || data.movies || data.series_info || [];
                    movies.forEach(movie => {
                        const movieLink = movie.href || movie.movies_href || movie.series_href || '#';
                        if (!isDuplicateMovie(movieLink, section)) {
                            const movieData = { id: movie.id || movie.movies_id || `movie_${Date.now()}_${Math.random()}`.replace('.',''), title: movie.name || movie.movies_name || movie.series_name || 'بدون عنوان', imageUrl: movie.img || movie.movies_img || movie.series_img || 'public/placeholder.svg', link: movieLink, category: section, hidden: false, site: extractSiteName(movieLink), dateAdded: new Date().toISOString(), isFavorite: false };
                            appData.movies.push(movieData);
                            totalAdded++;
                        }
                    });
                } catch (error) {
                    console.error('خطأ في قراءة الملف:', file.name, error);
                }
                resolve();
            };
            reader.readAsText(file);
        });
    }
    saveData();
    updateCounters();
    displayMovies();
    alert(`تم إضافة ${totalAdded} فيلم من ${files.length} ملف بنجاح`);
}

function manualAddMovie() {
    const name = document.getElementById('manualMovieName').value.trim();
    const link = document.getElementById('manualMovieLink').value.trim();
    const image = document.getElementById('manualMovieImage').value.trim();
    const section = document.getElementById('manualMovieSection').value;
    if (!name || !link || !section) return alert('الرجاء ملء جميع الحقول المطلوبة');
    if (isDuplicateMovie(link, section)) return alert('هذا الفيلم موجود بالفعل في هذا القسم');
    appData.movies.push({ id: `movie_${Date.now()}`, title: name, imageUrl: image || 'public/placeholder.svg', link, category: section, hidden: false, site: extractSiteName(link), dateAdded: new Date().toISOString(), isFavorite: false });
    saveData();
    updateCounters();
    displayMovies();
    document.getElementById('manualMovieName').value = '';
    document.getElementById('manualMovieLink').value = '';
    document.getElementById('manualMovieImage').value = '';
    alert('تم إضافة الفيلم بنجاح');
}