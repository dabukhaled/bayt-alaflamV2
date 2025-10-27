
// تعديلات لإصلاح مشكلة عرض أفلام الأقسام الخاصة في وضع الوضع العائلي

// تعديل دالة updateCounters
function updateCounters() {
    const allMovies = appData.movies.filter(m => !m.hidden);
    const familyMode = appData.settings.familyMode;
    const currentCounts = {};
    const allCategories = new Set(Object.keys(appData.categoryTotalCounts).concat(appData.movies.map(m => m.category)));

    // Calculate actual counts from the loaded movies
    allCategories.forEach(section => {
        currentCounts[section] = allMovies.filter(m => m.category === section).length;
    });

    // Calculate total count for 'all' section
    currentCounts['all'] = allMovies.filter(m => !(familyMode && (m.category.startsWith('r') || m.category.startsWith('s') || m.category.startsWith('x') ||
        m.category === 'selected_r' || m.category === 'selected_s' || 
        m.category === 'selected_x' || m.category === 'thursday_night'))).length;

    // Update the categoryTotalCounts with actual counts from loaded movies
    // This ensures the counters show real data, not just from manifest
    for (const section in currentCounts) {
        if (section !== 'all') {
            appData.categoryTotalCounts[section] = currentCounts[section];
        }
    }

    // Update all counters in the UI
    for (const section in currentCounts) {
        const counter = document.getElementById(`counter-${section}`);
        if (counter) {
            // Show the actual count of movies in each section
            counter.textContent = `${currentCounts[section]}`;
        }
    }
}
