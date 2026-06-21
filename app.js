/**
 * KU-ELLA Club Management System
 * Core Application Logic (States, LocalStorage, CSV Parser, Chart.js & Calendar)
 */

// --- 1. DEFAULT DATA ---
const defaultBudgets = [
    { id: 'b1', date: '2026-06-02', type: '수입', amount: 150000, location: '신한은행', purpose: '1학기 정기회비 납부', user: '회원 일동' },
    { id: 'b2', date: '2026-06-03', type: '지출', amount: 45000, location: '학생회관 2층 대강당', purpose: '동아리 신입 부원 환영회 다과 구매', user: '정산자 김민수' },
    { id: 'b3', date: '2026-06-10', type: '지출', amount: 80000, location: '고대정문 인쇄소', purpose: '동아리 홍보 브로셔 및 포스터 인쇄', user: '정산자 이영희' },
    { id: 'b4', date: '2026-06-15', type: '수입', amount: 50000, location: '신한은행', purpose: '동아리 연합 지원금 수령', user: '총무 박준서' }
];

const defaultSchedules = [
    { id: 's1', date: '2026-06-03', time: '18:00', title: '신입 부원 웰컴 파티', location: '대강당', target: '영문학과 동아리 전원' },
    { id: 's2', date: '2026-06-10', time: '17:00', title: '학술세미나 1차', location: '서관 204호', target: '발표 부원 및 참관자' },
    { id: 's3', date: '2026-06-21', time: '15:00', title: '6월 정기 총회 및 회계 보고', location: '서관 101호', target: '정회원 전체' },
    { id: 's4', date: '2026-06-25', time: '19:00', title: '기말고사 종강 파티 및 뒤풀이', location: '참살이길 주막', target: '동아리 부원 전체' }
];

// --- 2. STATE MANAGEMENT ---
let budgetState = JSON.parse(localStorage.getItem('ku_ella_budgets')) || defaultBudgets;
let scheduleState = JSON.parse(localStorage.getItem('ku_ella_schedules')) || defaultSchedules;

let currentYear = 2026;
let currentMonth = 5; // 0-indexed (5 = June)
let selectedDate = '2026-06-21'; // Default selected date matches current local time
let financeChartInstance = null;

// --- 3. HELPER FUNCTIONS: CSV PARSER & WRITER ---

/**
 * Parses CSV string to Array of Objects
 * Matches both budgets (6 fields) and schedules (5 fields) based on header count
 */
function parseCSV(text) {
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
    if (lines.length < 2) return { type: null, data: [] };

    // Standard header check
    const header = lines[0].split(',').map(h => h.replace(/^["']|["']$/g, '').trim());
    const dataRows = lines.slice(1);

    const parsedData = dataRows.map((row, idx) => {
        // Matches commas outside quotes
        const values = row.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || row.split(',');
        const cleanValues = values.map(v => v.replace(/^["']|["']$/g, '').trim());
        
        const obj = {};
        header.forEach((key, index) => {
            obj[key] = cleanValues[index] || '';
        });
        obj.id = Date.now().toString(36) + idx; // Generate unique ID
        return obj;
    });

    // Detect type
    if (header.includes('액수') || header.includes('amount')) {
        // Remap Korean field names if necessary
        const remapped = parsedData.map(d => ({
            id: d.id,
            date: d.날짜 || d.date || new Date().toISOString().split('T')[0],
            type: d.구분 || d.type || '지출',
            amount: parseInt(d.액수 || d.amount || '0', 10),
            location: d.사용처 || d.location || '',
            purpose: d.사용용도 || d.purpose || '',
            user: d.입금자 || d.정산자 || d.user || d['정산자/입금자'] || ''
        }));
        return { type: 'budget', data: remapped };
    } else {
        const remapped = parsedData.map(d => ({
            id: d.id,
            date: d.날짜 || d.date || new Date().toISOString().split('T')[0],
            time: d.시간 || d.time || '12:00',
            title: d.일정 || d.title || d.일정명 || '새 일정',
            location: d.장소 || d.location || '',
            target: d.참석대상 || d.target || d['참석 대상'] || '전체'
        }));
        return { type: 'schedule', data: remapped };
    }
}

/**
 * Converts arrays to downloadable CSV string
 */
function convertToCSV(array, headers, keys) {
    const csvRows = [];
    csvRows.push(headers.join(','));

    for (const row of array) {
        const values = keys.map(key => {
            const val = row[key];
            // Escape double quotes and wrap in quotes if contains comma
            const stringVal = (val === null || val === undefined) ? '' : String(val);
            if (stringVal.includes(',') || stringVal.includes('"') || stringVal.includes('\n')) {
                return `"${stringVal.replace(/"/g, '""')}"`;
            }
            return stringVal;
        });
        csvRows.push(values.join(','));
    }
    return csvRows.join('\n');
}

function saveStatesToStorage() {
    localStorage.setItem('ku_ella_budgets', JSON.stringify(budgetState));
    localStorage.setItem('ku_ella_schedules', JSON.stringify(scheduleState));
}

// --- 4. COMPONENT RENDERING ---

// Tab Switcher
function initTabNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    const tabContents = document.querySelectorAll('.tab-content');

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            navItems.forEach(nav => nav.classList.remove('active'));
            tabContents.forEach(tab => tab.classList.remove('active'));

            item.classList.add('active');
            const targetTab = item.getAttribute('data-tab');
            document.getElementById(targetTab).classList.add('active');

            if (targetTab === 'dashboard') {
                renderDashboard();
            } else if (targetTab === 'budget') {
                renderBudgetTable();
            } else if (targetTab === 'schedule') {
                renderCalendar();
                renderSelectedDateSchedules();
            }
        });
    });
}

// Format currency
function formatKRW(number) {
    return new Intl.NumberFormat('ko-KR', { style: 'currency', currency: 'KRW' }).format(number).replace('₩', '') + '원';
}

// Dashboard Update
function renderDashboard() {
    // Calculatings totals
    let totalIncome = 0;
    let totalExpense = 0;

    budgetState.forEach(b => {
        if (b.type === '수입') totalIncome += Number(b.amount);
        else totalExpense += Number(b.amount);
    });

    const balance = totalIncome - totalExpense;

    document.getElementById('dash-balance').innerText = formatKRW(balance);
    document.getElementById('dash-income').innerText = formatKRW(totalIncome);
    document.getElementById('dash-expense').innerText = formatKRW(totalExpense);

    // Color code balance card
    const balanceCard = document.querySelector('.total-balance');
    if (balance < 0) {
        balanceCard.style.borderLeft = '4px solid var(--danger)';
    } else {
        balanceCard.style.borderLeft = '4px solid var(--accent-color)';
    }

    // Render Recent Budget List (up to 5)
    const recentBudgets = [...budgetState]
        .sort((a, b) => new Date(b.date) - new Date(a.date))
        .slice(0, 5);

    const recentTbody = document.getElementById('dash-recent-budget-tbody');
    if (recentBudgets.length === 0) {
        recentTbody.innerHTML = `<tr><td colspan="6" class="empty-state"><i class="fa-solid fa-receipt"></i><p>등록된 회비 내역이 없습니다.</p></td></tr>`;
    } else {
        recentTbody.innerHTML = recentBudgets.map(b => `
            <tr>
                <td>${b.date}</td>
                <td><span class="badge ${b.type === '수입' ? 'badge-income' : 'badge-expense'}">${b.type}</span></td>
                <td>${formatKRW(b.amount)}</td>
                <td>${b.location}</td>
                <td>${b.purpose}</td>
                <td>${b.user}</td>
            </tr>
        `).join('');
    }

    // Render Upcoming Schedules
    const todayStr = new Date().toISOString().split('T')[0];
    const upcomingSchedules = [...scheduleState]
        .filter(s => s.date >= todayStr)
        .sort((a, b) => new Date(a.date) - new Date(b.date))
        .slice(0, 4);

    const upcomingList = document.getElementById('dash-upcoming-list');
    if (upcomingSchedules.length === 0) {
        upcomingList.innerHTML = `<li class="empty-state"><i class="fa-solid fa-calendar-xmark"></i><p>다가오는 일정이 없습니다.</p></li>`;
    } else {
        upcomingList.innerHTML = upcomingSchedules.map(s => {
            const dateObj = new Date(s.date);
            const month = dateObj.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
            const day = dateObj.getDate();
            return `
                <li class="upcoming-item">
                    <div class="upcoming-date-badge">
                        <span class="day">${day}</span>
                        <span class="month">${month}</span>
                    </div>
                    <div class="upcoming-detail">
                        <h4>${s.title}</h4>
                        <p><i class="fa-regular fa-clock"></i> ${s.time} | <i class="fa-solid fa-location-dot"></i> ${s.location}</p>
                    </div>
                </li>
            `;
        }).join('');
    }

    renderFinanceChart();
}

// Chart.js render function
function renderFinanceChart() {
    const ctx = document.getElementById('financeChart').getContext('2d');
    if (financeChartInstance) {
        financeChartInstance.destroy();
    }

    // Process budget state by month for visual analysis
    const monthlySummary = {};
    budgetState.forEach(b => {
        const monthKey = b.date.substring(0, 7); // 'YYYY-MM'
        if (!monthlySummary[monthKey]) {
            monthlySummary[monthKey] = { income: 0, expense: 0 };
        }
        if (b.type === '수입') monthlySummary[monthKey].income += b.amount;
        else monthlySummary[monthKey].expense += b.amount;
    });

    const sortedMonths = Object.keys(monthlySummary).sort();
    const incomeData = sortedMonths.map(m => monthlySummary[m].income);
    const expenseData = sortedMonths.map(m => monthlySummary[m].expense);
    const labelMonths = sortedMonths.map(m => {
        const parts = m.split('-');
        return `${parts[1]}월`;
    });

    financeChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labelMonths.length > 0 ? labelMonths : ['N/A'],
            datasets: [
                {
                    label: '수입',
                    data: incomeData.length > 0 ? incomeData : [0],
                    backgroundColor: 'rgba(48, 209, 88, 0.7)',
                    borderColor: 'rgb(48, 209, 88)',
                    borderWidth: 1,
                    borderRadius: 4
                },
                {
                    label: '지출',
                    data: expenseData.length > 0 ? expenseData : [0],
                    backgroundColor: 'rgba(255, 69, 58, 0.7)',
                    borderColor: 'rgb(255, 69, 58)',
                    borderWidth: 1,
                    borderRadius: 4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    labels: { color: '#F5F5F7', font: { family: 'Noto Sans KR' } }
                }
            },
            scales: {
                x: {
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: { color: '#8E8E93', font: { family: 'Noto Sans KR' } }
                },
                y: {
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: { color: '#8E8E93' }
                }
            }
        }
    });
}

// Budget Table (Tab 2)
function renderBudgetTable() {
    const tbody = document.getElementById('budget-list-tbody');
    // Sort by newest date
    const sorted = [...budgetState].sort((a, b) => new Date(b.date) - new Date(a.date));

    if (sorted.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-state"><i class="fa-solid fa-wallet"></i><p>기록된 회비 내역이 없습니다. '내역 추가' 버튼으로 등록해보세요.</p></td></tr>`;
        return;
    }

    tbody.innerHTML = sorted.map(b => `
        <tr>
            <td>${b.date}</td>
            <td><span class="badge ${b.type === '수입' ? 'badge-income' : 'badge-expense'}">${b.type}</span></td>
            <td><strong>${formatKRW(b.amount)}</strong></td>
            <td>${b.location}</td>
            <td>${b.purpose}</td>
            <td>${b.user}</td>
            <td>
                <div class="schedule-actions">
                    <button class="btn btn-secondary btn-sm" onclick="editBudget('${b.id}')"><i class="fa-solid fa-pen"></i></button>
                    <button class="btn btn-secondary btn-sm" onclick="deleteBudget('${b.id}')" style="color: var(--danger)"><i class="fa-solid fa-trash"></i></button>
                </div>
            </td>
        </tr>
    `).join('');
}

// Global functions for Budget Action (due to onclick usage)
window.editBudget = function(id) {
    const b = budgetState.find(item => item.id === id);
    if (!b) return;

    document.getElementById('budget-modal-title').innerText = '회비 내역 수정';
    document.getElementById('budget-id').value = b.id;
    document.getElementById('budget-date').value = b.date;
    document.getElementById('budget-type').value = b.type;
    document.getElementById('budget-amount').value = b.amount;
    document.getElementById('budget-location').value = b.location;
    document.getElementById('budget-purpose').value = b.purpose;
    document.getElementById('budget-user').value = b.user;

    document.getElementById('budget-modal').classList.add('open');
};

window.deleteBudget = function(id) {
    if (confirm('이 회비 내역을 정말 삭제하시겠습니까?')) {
        budgetState = budgetState.filter(item => item.id !== id);
        saveStatesToStorage();
        renderBudgetTable();
        renderDashboard();
    }
};

// Schedule & Calendar Section (Tab 3)
function renderCalendar() {
    const calendarDays = document.getElementById('calendar-days');
    const calendarTitle = document.getElementById('calendar-title');

    calendarTitle.innerText = `${currentYear}년 ${currentMonth + 1}월`;

    // First day and total days of the month
    const firstDayIndex = new Date(currentYear, currentMonth, 1).getDay();
    const lastDay = new Date(currentYear, currentMonth + 1, 0).getDate();
    const prevLastDay = new Date(currentYear, currentMonth, 0).getDate();

    let days = '';

    // Prev month days filler
    for (let x = firstDayIndex; x > 0; x--) {
        days += `<div class="day-cell other-month"><span class="day-number">${prevLastDay - x + 1}</span></div>`;
    }

    // Current month days
    for (let i = 1; i <= lastDay; i++) {
        const fullDate = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
        
        // Check for schedules on this day
        const hasSchedule = scheduleState.some(s => s.date === fullDate);
        const hasIndicator = hasSchedule ? `<div class="day-indicator"></div>` : '';
        
        const isToday = new Date().toISOString().split('T')[0] === fullDate ? 'today' : '';
        const isSelected = selectedDate === fullDate ? 'active-day' : '';

        days += `
            <div class="day-cell ${isToday} ${isSelected}" data-date="${fullDate}">
                <span class="day-number">${i}</span>
                ${hasIndicator}
            </div>
        `;
    }

    // Next month days filler to complete grid
    const totalCells = firstDayIndex + lastDay;
    const nextDaysFiller = 42 - totalCells; // 6 rows * 7 days = 42
    for (let j = 1; j <= nextDaysFiller; j++) {
        days += `<div class="day-cell other-month"><span class="day-number">${j}</span></div>`;
    }

    calendarDays.innerHTML = days;

    // Attach click listeners to day cells
    const dayCells = calendarDays.querySelectorAll('.day-cell:not(.other-month)');
    dayCells.forEach(cell => {
        cell.addEventListener('click', () => {
            dayCells.forEach(c => c.classList.remove('active-day'));
            cell.classList.add('active-day');
            selectedDate = cell.getAttribute('data-date');
            renderSelectedDateSchedules();
        });
    });
}

function renderSelectedDateSchedules() {
    const listContainer = document.getElementById('selected-date-schedule-list');
    const titleContainer = document.getElementById('selected-date-title');

    // Parse date for visual title
    const dateParts = selectedDate.split('-');
    titleContainer.innerText = `${dateParts[0]}년 ${Number(dateParts[1])}월 ${Number(dateParts[2])}일 일정`;

    const daySchedules = scheduleState.filter(s => s.date === selectedDate);

    if (daySchedules.length === 0) {
        listContainer.innerHTML = `
            <div class="empty-state">
                <i class="fa-solid fa-calendar-day"></i>
                <p>이 날짜에 등록된 일정이 없습니다.</p>
            </div>
        `;
        return;
    }

    listContainer.innerHTML = daySchedules.map(s => `
        <div class="schedule-item">
            <div class="schedule-item-header">
                <span class="schedule-title">${s.title}</span>
                <span class="schedule-time">${s.time}</span>
            </div>
            <div class="schedule-meta">
                <p><i class="fa-solid fa-location-dot"></i> 장소: ${s.location}</p>
                <p><i class="fa-solid fa-users"></i> 대상: ${s.target}</p>
            </div>
            <div class="schedule-actions">
                <button class="btn btn-secondary btn-sm" onclick="editSchedule('${s.id}')"><i class="fa-solid fa-pen"></i></button>
                <button class="btn btn-secondary btn-sm" onclick="deleteSchedule('${s.id}')" style="color: var(--danger)"><i class="fa-solid fa-trash"></i></button>
            </div>
        </div>
    `).join('');
}

// Global functions for Schedules
window.editSchedule = function(id) {
    const s = scheduleState.find(item => item.id === id);
    if (!s) return;

    document.getElementById('schedule-modal-title').innerText = '일정 수정';
    document.getElementById('schedule-id').value = s.id;
    document.getElementById('schedule-date').value = s.date;
    document.getElementById('schedule-time').value = s.time;
    document.getElementById('schedule-title').value = s.title;
    document.getElementById('schedule-location').value = s.location;
    document.getElementById('schedule-target').value = s.target;

    document.getElementById('schedule-modal').classList.add('open');
};

window.deleteSchedule = function(id) {
    if (confirm('이 일정을 정말 삭제하시겠습니까?')) {
        scheduleState = scheduleState.filter(item => item.id !== id);
        saveStatesToStorage();
        renderCalendar();
        renderSelectedDateSchedules();
        renderDashboard();
    }
};

// --- 5. MODALS & SUBMIT HANDLERS ---
function initModals() {
    // Budget Modals trigger
    const addBudgetBtn = document.getElementById('add-budget-btn');
    const budgetModal = document.getElementById('budget-modal');
    const closeBudgetBtn = document.getElementById('close-budget-modal');
    const cancelBudgetBtn = document.getElementById('cancel-budget-modal');
    const budgetForm = document.getElementById('budget-form');

    addBudgetBtn.addEventListener('click', () => {
        document.getElementById('budget-modal-title').innerText = '회비 내역 추가';
        budgetForm.reset();
        document.getElementById('budget-id').value = '';
        document.getElementById('budget-date').value = new Date().toISOString().split('T')[0];
        budgetModal.classList.add('open');
    });

    const closeBudgetModal = () => budgetModal.classList.remove('open');
    closeBudgetBtn.addEventListener('click', closeBudgetModal);
    cancelBudgetBtn.addEventListener('click', closeBudgetModal);

    budgetForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const id = document.getElementById('budget-id').value;
        const budgetData = {
            id: id || Date.now().toString(36),
            date: document.getElementById('budget-date').value,
            type: document.getElementById('budget-type').value,
            amount: Number(document.getElementById('budget-amount').value),
            location: document.getElementById('budget-location').value,
            purpose: document.getElementById('budget-purpose').value,
            user: document.getElementById('budget-user').value,
        };

        if (id) {
            // Update
            const index = budgetState.findIndex(b => b.id === id);
            budgetState[index] = budgetData;
        } else {
            // Add new
            budgetState.push(budgetData);
        }

        saveStatesToStorage();
        closeBudgetModal();
        renderBudgetTable();
        renderDashboard();
    });

    // Schedule Modals trigger
    const addScheduleBtn = document.getElementById('add-schedule-btn');
    const scheduleModal = document.getElementById('schedule-modal');
    const closeScheduleBtn = document.getElementById('close-schedule-modal');
    const cancelScheduleBtn = document.getElementById('cancel-schedule-modal');
    const scheduleForm = document.getElementById('schedule-form');

    addScheduleBtn.addEventListener('click', () => {
        document.getElementById('schedule-modal-title').innerText = '일정 추가';
        scheduleForm.reset();
        document.getElementById('schedule-id').value = '';
        document.getElementById('schedule-date').value = selectedDate;
        scheduleModal.classList.add('open');
    });

    const closeScheduleModal = () => scheduleModal.classList.remove('open');
    closeScheduleBtn.addEventListener('click', closeScheduleModal);
    cancelScheduleBtn.addEventListener('click', closeScheduleModal);

    scheduleForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const id = document.getElementById('schedule-id').value;
        const scheduleData = {
            id: id || Date.now().toString(36),
            date: document.getElementById('schedule-date').value,
            time: document.getElementById('schedule-time').value,
            title: document.getElementById('schedule-title').value,
            location: document.getElementById('schedule-location').value,
            target: document.getElementById('schedule-target').value,
        };

        if (id) {
            // Update
            const index = scheduleState.findIndex(s => s.id === id);
            scheduleState[index] = scheduleData;
        } else {
            // Add new
            scheduleState.push(scheduleData);
        }

        saveStatesToStorage();
        closeScheduleModal();
        renderCalendar();
        renderSelectedDateSchedules();
        renderDashboard();
    });
}

// Calendar Month Navigation
function initCalendarNavigation() {
    document.getElementById('prev-month-btn').addEventListener('click', () => {
        currentMonth--;
        if (currentMonth < 0) {
            currentMonth = 11;
            currentYear--;
        }
        renderCalendar();
    });

    document.getElementById('next-month-btn').addEventListener('click', () => {
        currentMonth++;
        if (currentMonth > 11) {
            currentMonth = 0;
            currentYear++;
        }
        renderCalendar();
    });
}

// --- 6. CSV IMPORT / EXPORT SYNC LOGIC ---
function initCSVSync() {
    const importInput = document.getElementById('csv-import-input');
    const exportBtn = document.getElementById('csv-export-btn');

    // IMPORT
    importInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = function(evt) {
            const csvText = evt.target.result;
            const parsed = parseCSV(csvText);

            if (!parsed.type) {
                alert('잘못된 형식의 CSV 파일입니다.');
                return;
            }

            if (parsed.type === 'budget') {
                if (confirm(`불러온 CSV에서 ${parsed.data.length}개의 회비 데이터를 연동하시겠습니까? (기존 데이터 유지)`)) {
                    budgetState = [...budgetState, ...parsed.data];
                    saveStatesToStorage();
                    renderBudgetTable();
                    renderDashboard();
                    alert('회비 내역 연동이 완료되었습니다.');
                }
            } else if (parsed.type === 'schedule') {
                if (confirm(`불러온 CSV에서 ${parsed.data.length}개의 일정을 연동하시겠습니까? (기존 데이터 유지)`)) {
                    scheduleState = [...scheduleState, ...parsed.data];
                    saveStatesToStorage();
                    renderCalendar();
                    renderSelectedDateSchedules();
                    renderDashboard();
                    alert('일정 연동이 완료되었습니다.');
                }
            }
            importInput.value = ''; // Reset input element
        };
        reader.readAsText(file, 'EUC-KR'); // Read with Korean support encoding
    });

    // EXPORT
    exportBtn.addEventListener('click', () => {
        // Show dual option (Budgets or Schedules) via simple confirm custom flow
        const choice = confirm('확인(OK)을 누르면 [회비 목록 CSV], 취소(Cancel)를 누르면 [일정 목록 CSV]가 다운로드됩니다.');
        
        let csvContent = '';
        let filename = '';

        if (choice) {
            // Export Budgets
            const headers = ['날짜', '구분', '액수', '사용처', '사용용도', '정산자'];
            const keys = ['date', 'type', 'amount', 'location', 'purpose', 'user'];
            csvContent = convertToCSV(budgetState, headers, keys);
            filename = `ku_ella_budgets_${new Date().toISOString().split('T')[0]}.csv`;
        } else {
            // Export Schedules
            const headers = ['날짜', '시간', '일정', '장소', '참석대상'];
            const keys = ['date', 'time', 'title', 'location', 'target'];
            csvContent = convertToCSV(scheduleState, headers, keys);
            filename = `ku_ella_schedules_${new Date().toISOString().split('T')[0]}.csv`;
        }

        // Create virtual download element
        const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvContent], { type: 'text/csv;charset=utf-8;' }); // UTF-8 BOM
        const link = document.createElement('a');
        if (link.download !== undefined) {
            const url = URL.createObjectURL(blob);
            link.setAttribute('href', url);
            link.setAttribute('download', filename);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    });
}

// --- 7. APPLICATION INITIALIZATION ---
document.addEventListener('DOMContentLoaded', () => {
    initTabNavigation();
    initModals();
    initCalendarNavigation();
    initCSVSync();

    // Initial render
    renderDashboard();
});
