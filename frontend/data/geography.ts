export type CountryDefinition = {
  slug: string;
  title: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
};

export type CityDefinition = {
  slug: string;
  title: string;
  countrySlug: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
  marinaSlugs: string[];
};

export const ALL_COUNTRIES: CountryDefinition[] = [
  {
    slug: "montenegro",
    title: "Montenegro",
    description:
      "Discover premium yacht rentals and marina destinations across Montenegro, from Porto Montenegro to Budva and the Bay of Kotor.",
    seoTitle: "Yacht Rentals in Montenegro | Sharmar",
    seoDescription:
      "Explore yacht charters, catamarans, sailing boats, and premium marinas in Montenegro with Sharmar.",
  },
  {
    slug: "croatia",
    title: "Croatia",
    description:
      "Explore yacht charters and Adriatic marina destinations in Croatia, including Dubrovnik and Split.",
    seoTitle: "Yacht Rentals in Croatia | Sharmar",
    seoDescription:
      "Browse premium yacht rentals, sailing boats, and marina destinations in Croatia with Sharmar.",
  },
  {
    slug: "greece",
    title: "Greece",
    description:
      "Explore yacht charters and marina destinations across Greece, from Athens and the Greek islands to Mykonos, Santorini, Corfu, and Rhodes.",
    seoTitle: "Yacht Rentals in Greece | Sharmar",
    seoDescription:
      "Explore yacht charters, sailing boats, catamarans, and marina destinations across Greece with Sharmar.",
  },
];

export const ALL_CITIES: CityDefinition[] = [
  {
    slug: "tivat",
    title: "Tivat",
    countrySlug: "montenegro",
    description:
      "Tivat is a premium Montenegro yacht destination connected to Porto Montenegro and the Bay of Kotor coastline.",
    seoTitle: "Yacht Rentals in Tivat | Sharmar",
    seoDescription:
      "Find yacht rentals, catamarans, and sailing boats in Tivat, Montenegro, connected to Porto Montenegro.",
    marinaSlugs: ["porto-montenegro"],
  },
  {
    slug: "budva",
    title: "Budva",
    countrySlug: "montenegro",
    description:
      "Budva offers Adriatic yacht rentals, marina access, and coastal boat discovery in Montenegro.",
    seoTitle: "Yacht Rentals in Budva | Sharmar",
    seoDescription:
      "Explore yacht charters, motor boats, and sailing experiences around Budva Marina in Montenegro.",
    marinaSlugs: ["budva-marina"],
  },
  {
    slug: "kotor",
    title: "Kotor",
    countrySlug: "montenegro",
    description:
      "Kotor connects yacht renters with the Bay of Kotor, sailing routes, and premium marina discovery.",
    seoTitle: "Yacht Rentals in Kotor | Sharmar",
    seoDescription:
      "Discover sailing boats, catamarans, and yacht charters near Kotor Marina in Montenegro.",
    marinaSlugs: ["kotor-marina"],
  },
  {
    slug: "bar",
    title: "Bar",
    countrySlug: "montenegro",
    description:
      "Bar is a southern Montenegro yacht and boat rental destination with marina access, Adriatic routes, and sailing connections along the coast.",
    seoTitle: "Yacht Rentals in Bar | Sharmar",
    seoDescription:
      "Explore yacht rentals, catamarans, motor boats, and sailing boats from Bar, Montenegro with Sharmar.",
    marinaSlugs: ["bar"],
  },
  {
    slug: "herceg-novi",
    title: "Herceg Novi",
    countrySlug: "montenegro",
    description:
      "Herceg Novi is a Bay of Kotor gateway for yacht rentals, sailing routes, motor boats, and coastal marina discovery.",
    seoTitle: "Yacht Rentals in Herceg Novi | Sharmar",
    seoDescription:
      "Explore yacht rentals, sailing boats, catamarans, and motor boats around Herceg Novi, Montenegro with Sharmar.",
    marinaSlugs: ["herceg-novi-marina"],
  },
  {
    slug: "dubrovnik",
    title: "Dubrovnik",
    countrySlug: "croatia",
    description:
      "Dubrovnik is a Croatian Adriatic yacht destination for marina access, sailing trips, and premium charters.",
    seoTitle: "Yacht Rentals in Dubrovnik | Sharmar",
    seoDescription:
      "Browse yacht rentals, sailing boats, and marina access around Dubrovnik, Croatia.",
    marinaSlugs: ["dubrovnik-marina"],
  },
  {
    slug: "split",
    title: "Split",
    countrySlug: "croatia",
    description:
      "Split is a central Croatian yacht charter base with catamarans, sailing boats, and Adriatic marina access.",
    seoTitle: "Yacht Rentals in Split | Sharmar",
    seoDescription:
      "Explore yacht charters, catamarans, and sailing boats from Split Marina in Croatia.",
    marinaSlugs: ["split-marina"],
  },
  {
    slug: "athens",
    title: "Athens",
    countrySlug: "greece",
    description:
      "Explore yacht charters and marina destinations in Athens, a key Greece sailing base for routes toward the Saronic Gulf and Greek islands.",
    seoTitle: "Yacht Rentals in Athens | Sharmar",
    seoDescription:
      "Explore yacht charters, catamarans, sailing boats, and marina destinations in Athens, Greece.",
    marinaSlugs: ["athens-marina"],
  },
  {
    slug: "mykonos",
    title: "Mykonos",
    countrySlug: "greece",
    description:
      "Explore yacht charters and marina destinations in Mykonos, a Cyclades island destination for Greek island sailing.",
    seoTitle: "Yacht Rentals in Mykonos | Sharmar",
    seoDescription:
      "Explore yacht charters, catamarans, sailing boats, and marina destinations in Mykonos, Greece.",
    marinaSlugs: ["mykonos-marina"],
  },
  {
    slug: "santorini",
    title: "Santorini",
    countrySlug: "greece",
    description:
      "Explore yacht charters and marina destinations in Santorini, a Greek island destination for Cyclades sailing routes.",
    seoTitle: "Yacht Rentals in Santorini | Sharmar",
    seoDescription:
      "Explore yacht charters, catamarans, sailing boats, and marina destinations in Santorini, Greece.",
    marinaSlugs: ["santorini-marina"],
  },
  {
    slug: "corfu",
    title: "Corfu",
    countrySlug: "greece",
    description:
      "Explore yacht charters and marina destinations in Corfu, an Ionian island sailing base in western Greece.",
    seoTitle: "Yacht Rentals in Corfu | Sharmar",
    seoDescription:
      "Explore yacht charters, catamarans, sailing boats, and marina destinations in Corfu, Greece.",
    marinaSlugs: ["corfu-marina"],
  },
  {
    slug: "rhodes",
    title: "Rhodes",
    countrySlug: "greece",
    description:
      "Explore yacht charters and marina destinations in Rhodes, a Dodecanese island base for sailing in Greece.",
    seoTitle: "Yacht Rentals in Rhodes | Sharmar",
    seoDescription:
      "Explore yacht charters, catamarans, sailing boats, and marina destinations in Rhodes, Greece.",
    marinaSlugs: ["rhodes-marina"],
  },
];

// Decision 23.12.2026: Sharmar works only in Montenegro for now. Croatia and Greece stay in ALL_* for later,
// but their pages are not built, not linked and not in the sitemap (they had no boats).
export const ACTIVE_COUNTRY_SLUGS = ["montenegro"] as const;

export const COUNTRIES: CountryDefinition[] = ALL_COUNTRIES.filter((country) =>
  (ACTIVE_COUNTRY_SLUGS as readonly string[]).includes(country.slug)
);

export const CITIES: CityDefinition[] = ALL_CITIES.filter((city) =>
  (ACTIVE_COUNTRY_SLUGS as readonly string[]).includes(city.countrySlug)
);
