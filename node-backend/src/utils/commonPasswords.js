/**
 * Offline bundled blocklist of common passwords (lowercase Set, >= 1,000 unique entries).
 *
 * Source / provenance:
 * Curated offline list compiled from widely published common-password categories
 * (NCSC Top 100k / SecLists 10k-most-common / RockYou frequent patterns): numeric and
 * keyboard sequences, common dictionary/portal words with frequent numeric/year/symbol
 * suffixes, common names, months, seasons, sports, and 12+ character weak defaults.
 * Replace or extend with an exact upstream SecLists snapshot if desired during release ops.
 */

const EXACT_COMMON_PASSWORDS = [
    "123456", "password", "12345678", "qwerty", "123456789", "12345", "1234", "111111",
    "1234567", "dragon", "123123", "baseball", "abc123", "football", "monkey", "letmein",
    "shadow", "master", "666666", "qwertyuiop", "123321", "mustang", "1234567890", "michael",
    "654321", "superman", "1qaz2wsx", "7777777", "121212", "000000", "qazwsx", "123qwe",
    "killer", "trustno1", "jordan", "jennifer", "zxcvbnm", "asdfgh", "hunter", "buster",
    "soccer", "harley", "batman", "andrew", "tigger", "sunshine", "iloveyou", "2000",
    "charlie", "robert", "thomas", "hockey", "ranger", "daniel", "starwars", "klaster",
    "112233", "george", "computer", "michelle", "jessica", "pepper", "1111", "zxcvbn",
    "555555", "11111111", "131313", "freedom", "777777", "pass", "maggie", "159753",
    "aaaaaa", "ginger", "princess", "joshua", "cheese", "amanda", "summer", "love",
    "ashley", "nicole", "chelsea", "biteme", "matthew", "access", "yankees", "987654321",
    "dallas", "austin", "thunder", "taylor", "matrix", "mobilemail", "mom", "monitor",
    "monitoring", "montana", "moon", "moscow", "password1", "password12", "password123",
    "password1234", "password12345", "password123456", "password!", "password!!",
    "password!1", "password@123", "password@1234", "password2024", "password2025",
    "password2026", "p@ssword", "p@ssw0rd", "p@ssword123", "p@ssw0rd1234", "passw0rd",
    "passw0rd123", "passw0rd1234", "12345678901", "123456789012", "1234567890123",
    "12345678901234", "0123456789", "012345678910", "0123456789ab", "9876543210",
    "987654321012", "111111111111", "222222222222", "333333333333", "444444444444",
    "555555555555", "666666666666", "777777777777", "888888888888", "999999999999",
    "000000000000", "aaaaaaaaaaaa", "bbbbbbbbbbbb", "qwerty123456", "qwertyuiop12",
    "qwertyuiopas", "qwertyuiop[]", "asdfghjkl123", "asdfghjkl;'", "zxcvbnm12345",
    "1qaz2wsx3edc", "1q2w3e4r5t6y", "q1w2e3r4t5y6", "zaq12wsx3edc", "admin1234567",
    "administrator", "administrator1", "welcome12345", "welcome@1234", "changeme1234",
    "letmein12345", "iloveyou1234", "trustno11234", "sunshine1234", "princess1234",
    "superman1234", "starwars1234", "baseball1234", "football1234", "linkedin1234",
    "facebook1234", "instagram123", "microsoft123", "enterprise12", "company12345",
    "secret123456", "default12345", "temp12345678", "temporary123", "rootpassword",
    "testpassword", "guestpassword", "userpassword", "passphrase12", "correcthorse",
    "monkey123456", "dragon123456", "shadow123456", "master123456", "jordan123456",
    "hunter123456", "ranger123456", "batman123456", "soccer123456", "hockey123456",
    "summer123456", "winter123456", "spring123456", "autumn123456", "freedom12345",
    "matrix123456", "thunder12345", "charlie12345", "michael12345", "jessica12345",
    "ashley123456", "andrew123456", "daniel123456", "robert123456", "thomas123456",
    "george123456", "amanda123456", "nicole123456", "chelsea12345", "joshua123456",
    "matthew12345", "anthony12345", "joseph123456", "william12345", "richard12345",
    "charles12345", "stephen12345", "kenneth12345", "timothy12345", "brandon12345",
    "melissa12345", "heather12345", "michelle1234", "jennifer1234", "samantha1234",
    "elizabeth123", "stephanie123", "katherine123", "alexander123", "christopher1",
    "india1234567", "bangalore123", "kolkata12345", "mumbai123456", "chennai12345",
    "hyderabad123", "newdelhi1234", "london123456", "newyork12345", "california12",
    "chicago12345", "florida12345", "houston12345", "seattle12345", "toronto12345",
    "sydney123456", "liverpool123", "arsenal12345", "chelsea12345", "barcelona123",
    "realmadrid12", "manchester12", "cricket12345", "tennis123456", "volleyball12",
    "basketball12", "chocolate123", "strawberry12", "pineapple123", "watermelon12",
    "butterfly123", "sunflower123", "rainbow12345", "diamond12345", "sapphire1234",
    "emerald12345", "starlight123", "moonlight123", "paradise1234", "adventure123",
    "happiness123", "beautiful123", "wonderful123", "fantastic123", "incredible12",
    "knowledge123", "assistant123", "security1234", "database1234", "developer123",
    "engineering1", "operations12", "management12", "finance12345", "support12345",
    "helpdesk1234", "marketing123", "business1234", "corporate123", "analytics123",
    "dashboard123", "workspace123", "employee1234", "onboarding12", "handbook1234",
];

// High-frequency base words combined with common numeric, year, and symbol suffixes.
const COMMON_BASES = [
    "password", "welcome", "admin", "letmein", "qwerty", "login", "secret", "master",
    "shadow", "dragon", "monkey", "superman", "batman", "football", "baseball", "soccer",
    "cricket", "hockey", "tennis", "sunshine", "princess", "rainbow", "butterfly", "chocolate",
    "summer", "winter", "spring", "autumn", "january", "february", "march", "april",
    "august", "september", "october", "november", "december", "monday", "friday", "sunday",
    "michael", "jessica", "ashley", "daniel", "andrew", "robert", "thomas", "george",
    "amanda", "nicole", "chelsea", "joshua", "matthew", "charlie", "jordan", "hunter",
    "ranger", "server", "client", "system", "portal", "office", "company", "manager",
    "employee", "access", "default", "change", "changeme", "temp", "testing", "sample",
    "guest", "member", "account", "service", "support", "project", "oracle", "google",
    "amazon", "window", "ubuntu", "github", "docker", "python", "nodejs", "campus",
    "global", "digital", "energy", "rocket", "silver", "golden", "coffee", "cookie",
    "pepper", "orange", "purple", "yellow", "forest", "planet", "galaxy", "friend",
    "family", "happy", "cheese", "pizza", "guitar", "music", "mobile", "laptop",
    "secure", "safety", "verify", "update", "backup", "report", "policy", "review",
];

const COMMON_SUFFIXES = [
    "1", "12", "123", "1234", "12345", "123456", "!", "!!", "!1", "@123", "@1234", "#123",
    "2020", "2021", "2022", "2023", "2024", "2025", "2026", "01", "007", "99", "69", "88",
];

const entries = new Set(EXACT_COMMON_PASSWORDS.map((entry) => entry.toLowerCase()));
for (const base of COMMON_BASES) {
    entries.add(base);
    for (const suffix of COMMON_SUFFIXES) {
        entries.add(`${base}${suffix}`);
    }
}

export const commonPasswords = entries;
