// Bootstrap Icons names (without "bi-") that a card can use.
export const CARD_ICONS = [
  "wallet2", "cart", "house", "car-front", "lightning-charge", "cup-hot", "heart-pulse",
  "controller", "airplane", "mortarboard", "gift", "phone", "bag", "piggy-bank",
  // food
  "basket", "egg-fried", "cup-straw", "shop",
  // home and bills
  "droplet", "building", "key", "tools", "wifi", "tv", "receipt",
  // getting around
  "fuel-pump", "bus-front", "train-front", "bicycle", "suitcase2",
  // health and personal care
  "hospital", "capsule", "heart", "scissors", "shield-check",
  // fun and learning
  "film", "book", "palette", "camera", "balloon", "trophy", "tree", "laptop", "umbrella",
  // money and work
  "briefcase", "cash-coin", "cash-stack", "credit-card", "bank", "graph-up-arrow", "tag",
];
// Extra words the icon search matches besides the icon's own name.
export const CARD_ICON_KEYWORDS = {
  wallet2: "money cash", cart: "groceries shopping", house: "home rent", "car-front": "transport",
  "lightning-charge": "electricity power", "cup-hot": "coffee drink", "heart-pulse": "health medical",
  controller: "games fun", airplane: "travel flight", mortarboard: "school education", gift: "present",
  phone: "mobile load", bag: "shopping", "piggy-bank": "savings", basket: "food groceries",
  "egg-fried": "food breakfast meal", "cup-straw": "food drink", shop: "store", droplet: "water",
  building: "condo office", key: "rent", tools: "repair maintenance", wifi: "internet",
  tv: "television subscription", receipt: "bills", "fuel-pump": "gas transport",
  "bus-front": "transport commute", "train-front": "transport commute", bicycle: "bike transport",
  suitcase2: "travel luggage", hospital: "health medical", capsule: "medicine pharmacy",
  heart: "love health", scissors: "haircut salon", "shield-check": "insurance", film: "movie",
  palette: "art hobby", balloon: "party", tree: "nature", laptop: "computer", umbrella: "emergency",
  briefcase: "work job", "cash-coin": "money", "cash-stack": "money", "credit-card": "debt payment",
  "graph-up-arrow": "investment", tag: "other",
};
const DEFAULT_ICON = CARD_ICONS[0];
export const safeIcon = (icon) => (CARD_ICONS.includes(icon) ? icon : DEFAULT_ICON);
