// js/minschool.js - MinSchool Dashboard Logic

document.addEventListener('DOMContentLoaded', () => {
    initDashboard();
});

async function initDashboard() {
    await Promise.all([
        updateTimetable(),
        updateMeals(),
        updateNews()
    ]);
    initWeather();
}

// 1. Timetable Logic
async function updateTimetable() {
    const grade = document.getElementById('grade-select').value;
    const classNum = document.getElementById('class-select').value;
    const grid = document.getElementById('timetable-grid');

    const headers = grid.querySelectorAll('.grid-header');
    grid.innerHTML = '';
    headers.forEach(h => grid.appendChild(h));

    try {
        const schoolCode = '34848'; // 중동중학교
        const response = await fetch(`/api/school/timetable?code=${schoolCode}&grade=${grade}&class=${classNum}`);
        const data = await response.json();

        if (!data.success || !Array.isArray(data.schedule)) {
            throw new Error(data.error || 'Invalid timetable response');
        }

        for (let period = 1; period <= 7; period++) {
            const periodEl = document.createElement('div');
            periodEl.className = 'grid-period';
            periodEl.textContent = `${period}교시`;
            grid.appendChild(periodEl);

            for (let day = 1; day <= 5; day++) {
                const cell = document.createElement('div');
                cell.className = 'grid-cell';

                const periodData = data.schedule[period - 1]?.cells[day - 1];
                const subject = periodData?.subject || '-';
                const teacher = periodData?.teacher || '';

                cell.innerHTML = `
                    <span class="subject">${subject}</span>
                    <span class="teacher">${teacher}</span>
                `;
                grid.appendChild(cell);
            }
        }
    } catch (error) {
        console.error('Failed to load timetable:', error);
        const errorRow = document.createElement('div');
        errorRow.className = 'grid-cell';
        errorRow.style.gridColumn = '1 / -1';
        errorRow.textContent = '시간표를 불러오지 못했습니다. 다시 시도해 주세요.';
        grid.appendChild(errorRow);
    }
}

// 2. Meal Logic
async function updateMeals() {
    const mealInfo = document.getElementById('meal-info');
    try {
        const response = await fetch('/api/school/meals');
        const data = await response.json();

        if (data.mealServiceDietInfo) {
            const row = data.mealServiceDietInfo[1].row[0];
            const menu = row.DDISH_NM.split('<br/>');
            
            mealInfo.innerHTML = menu.map(item => `
                <div class="meal-item">${item.trim()}</div>
            `).join('');
        } else {
            mealInfo.innerHTML = '<div class="meal-item">오늘은 급식 정보가 없습니다.</div>';
        }
    } catch (error) {
        mealInfo.innerHTML = '<div class="meal-item">급식 정보를 불러오지 못했습니다.</div>';
    }
}

// 3. Weather Logic
const WEATHER_LOCATIONS = {
    seoul: { name: '서울', lat: 37.49, lon: 127.07 },
    busan: { name: '부산', lat: 35.1796, lon: 129.0756 },
    incheon: { name: '인천', lat: 37.4563, lon: 126.7052 },
    daejeon: { name: '대전', lat: 36.3504, lon: 127.3845 },
    daegu: { name: '대구', lat: 35.8714, lon: 128.6014 },
    gangneung: { name: '강릉', lat: 37.7519, lon: 128.8761 }
};

let weatherForecast = null;

function getSavedWeatherLocation() {
    return localStorage.getItem('weatherLocation') || 'seoul';
}

function setSavedWeatherLocation(locationKey) {
    localStorage.setItem('weatherLocation', locationKey);
}

function initWeather() {
    const select = document.getElementById('weather-location-select');
    const saveBtn = document.getElementById('weather-location-save');
    const popupClose = document.getElementById('weather-popup-close');
    const topWidget = document.getElementById('weather-top-widget');

    select.innerHTML = Object.entries(WEATHER_LOCATIONS).map(([key, location]) =>
        `<option value="${key}">${location.name}</option>`
    ).join('');

    const savedKey = getSavedWeatherLocation();
    select.value = savedKey;
    updateWeather(savedKey);

    select.addEventListener('change', (event) => {
        const newKey = event.target.value;
        setSavedWeatherLocation(newKey);
        updateWeather(newKey);
    });

    saveBtn.addEventListener('click', () => {
        const currentKey = select.value;
        setSavedWeatherLocation(currentKey);
        updateWeather(currentKey);
    });

    topWidget.addEventListener('click', openWeatherPopup);
    popupClose.addEventListener('click', closeWeatherPopup);
}

async function updateWeather(locationKey = getSavedWeatherLocation()) {
    const location = WEATHER_LOCATIONS[locationKey] || WEATHER_LOCATIONS.seoul;
    const weatherInfo = document.getElementById('weather-info');
    const topTemp = document.getElementById('top-weather-temp');
    const topCondition = document.getElementById('top-weather-condition');
    const topLocation = document.getElementById('top-weather-location');
    const popupTemp = document.getElementById('popup-current-temp');
    const popupDesc = document.getElementById('popup-weather-desc');
    const popupLocation = document.getElementById('popup-location');

    try {
        const response = await fetch(`/api/weather?lat=${location.lat}&lon=${location.lon}`);
        const data = await response.json();

        if (!data.current_weather) {
            throw new Error('Invalid weather response');
        }

        weatherForecast = data;
        const temp = Math.round(data.current_weather.temperature);
        const code = data.current_weather.weathercode;
        const description = getWeatherCondition(code);

        topTemp.textContent = `${temp}°`;
        topCondition.textContent = description;
        topLocation.textContent = location.name;
        popupTemp.textContent = `현재: ${temp}°`;
        popupDesc.textContent = description;
        popupLocation.textContent = `${location.name} 지역 기온`;

        if (weatherInfo) {
            weatherInfo.innerHTML = `
                <div class="temp">${temp}°</div>
                <div class="condition">${description}</div>
            `;
        }

        const popup = document.getElementById('weather-popup');
        if (!popup.classList.contains('hidden')) {
            renderWeatherChart(weatherForecast);
        }
    } catch (error) {
        console.error('Weather update failed:', error);
        topTemp.textContent = '--°';
        topCondition.textContent = '날씨 정보 오류';
        topLocation.textContent = location.name;
        popupTemp.textContent = '현재: --°';
        popupDesc.textContent = '정보를 불러올 수 없습니다.';
        if (weatherInfo) {
            weatherInfo.innerHTML = '<div class="condition">날씨 정보 오류</div>';
        }
    }
}

function getWeatherCondition(code) {
    const conditions = {
        0: '맑음',
        1: '대체로 맑음',
        2: '구름 조금',
        3: '흐림',
        45: '안개',
        48: '침강 안개',
        51: '가벼운 이슬비',
        53: '이슬비',
        55: '강한 이슬비',
        61: '약한 비',
        63: '비',
        65: '강한 비',
        71: '약한 눈',
        73: '눈',
        75: '강한 눈',
        95: '뇌우'
    };
    return conditions[code] || '정보 없음';
}

function openWeatherPopup() {
    const popup = document.getElementById('weather-popup');
    popup.classList.remove('hidden');
    if (weatherForecast) {
        renderWeatherChart(weatherForecast);
    }
}

function closeWeatherPopup() {
    const popup = document.getElementById('weather-popup');
    popup.classList.add('hidden');
}

function renderWeatherChart(data) {
    const canvas = document.getElementById('weather-chart');
    if (!canvas || !data?.hourly?.time || !data.hourly.temperature_2m) {
        return;
    }

    const ctx = canvas.getContext('2d');
    const times = data.hourly.time.slice(0, 24);
    const temps = data.hourly.temperature_2m.slice(0, 24).map(value => Math.round(value));
    const labels = times.map(t => t.slice(11, 16));

    const width = canvas.width;
    const height = canvas.height;
    const padding = 40;
    ctx.clearRect(0, 0, width, height);

    const minTemp = Math.min(...temps);
    const maxTemp = Math.max(...temps);
    const range = Math.max(maxTemp - minTemp, 4);

    const chartWidth = width - padding * 2;
    const chartHeight = height - padding * 2;

    ctx.fillStyle = '#07121f';
    ctx.fillRect(0, 0, width, height);

    const gradient = ctx.createLinearGradient(0, padding, 0, height - padding);
    gradient.addColorStop(0, 'rgba(76, 201, 240, 0.24)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
    ctx.fillStyle = gradient;
    ctx.fillRect(padding, padding, chartWidth, chartHeight);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
        const y = padding + (chartHeight / 4) * i;
        ctx.beginPath();
        ctx.moveTo(padding, y);
        ctx.lineTo(width - padding, y);
        ctx.stroke();
    }

    const points = temps.map((temperature, index) => {
        const x = padding + (chartWidth * index) / (temps.length - 1);
        const y = padding + chartHeight - ((temperature - minTemp) / range) * chartHeight;
        return { x, y, temp: temperature };
    });

    ctx.strokeStyle = '#4cc9f0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    points.forEach((point, index) => {
        if (index === 0) {
            ctx.moveTo(point.x, point.y);
        } else {
            ctx.lineTo(point.x, point.y);
        }
    });
    ctx.stroke();

    ctx.fillStyle = '#4cc9f0';
    points.forEach(point => {
        ctx.beginPath();
        ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
        ctx.fill();
    });

    ctx.fillStyle = '#d8e3ff';
    ctx.font = '12px Inter, sans-serif';
    ctx.textAlign = 'center';
    labels.forEach((label, index) => {
        if (index % 3 === 0) {
            const x = padding + (chartWidth * index) / (labels.length - 1);
            ctx.fillText(label, x, height - padding + 18);
        }
    });

    ctx.fillStyle = '#d8e3ff';
    ctx.textAlign = 'right';
    ctx.fillText(`${maxTemp}°`, width - padding, padding + 4);
    ctx.fillText(`${minTemp}°`, width - padding, height - padding);
}

// 4. News Logic
async function updateNews() {
    const newsInfo = document.getElementById('news-info');
    try {
        const response = await fetch('/api/school/news');
        const data = await response.json();
        
        if (data.success) {
            newsInfo.innerHTML = data.news.map(item => `
                <div class="news-item">
                    <a href="#" class="news-link">${item.title}</a>
                    <div class="news-date">${item.date}</div>
                </div>
            `).join('');
        }
    } catch (error) {
        newsInfo.innerHTML = '소식을 불러오지 못했습니다.';
    }
}
