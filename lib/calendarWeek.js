/** @param {Date} date @returns {string} */
exports.toLocalDateKey = function toLocalDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** @param {Date} [now] @returns {string[]} */
exports.getCurrentWeekDayKeys = function getCurrentWeekDayKeys(now = new Date()) {
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    return exports.toLocalDateKey(date);
  });
};

const londonCalendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
});

function londonDateKey(value) {
  const parts = londonCalendar.formatToParts(value);

  const part = (type) =>
    parts.find(item => item.type === type)?.value;

  return `${part('year')}-${part('month')}-${part('day')}`;
}

function londonWeekStart(value = new Date()) {
  const date = new Date(`${londonDateKey(value)}T00:00:00Z`);
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

exports.londonWeekStart = londonWeekStart;

exports.nextLondonMonday = function nextLondonMonday(now = new Date()) {
  const utc = Date.parse(londonWeekStart(now) + 'T00:00:00Z') + 7 * 86400000;
  // Check the offset at the target Monday, including clock-change Sundays.
  const bst = new Date(utc - 3600000);
  return londonDateKey(bst) === new Date(utc).toISOString().slice(0, 10) ? bst.getTime() : utc;
};
