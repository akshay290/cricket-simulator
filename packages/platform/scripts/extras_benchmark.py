"""Count extra runs and the frequency of each run amount in Cricsheet deliveries."""

EXTRAS = ("wides", "noballs", "byes", "legbyes")


def new_extras():
    return [[] for _ in EXTRAS]


def record_extras(totals, extras):
    for key, sizes in zip(EXTRAS, totals):
        runs = extras.get(key, 0)
        if runs:
            sizes.extend([0] * (runs - len(sizes)))
            sizes[runs - 1] += 1


def add_extras(totals, extras):
    for sizes, incoming in zip(totals, extras):
        sizes.extend([0] * (len(incoming) - len(sizes)))
        for index, deliveries in enumerate(incoming):
            sizes[index] += deliveries


def extra_runs(extras):
    return [sum(runs * deliveries for runs, deliveries in enumerate(sizes, 1)) for sizes in extras]
