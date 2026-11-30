# ---
# summary: Builds portfolio panel data from server-authoritative snapshots.
# ---
class_name PortfolioPresenter
extends RefCounted

const TerrainAccentColors: Dictionary[String, Color] = {
    "caracas": Color(0.63, 0.80, 0.96, 1.0),
    "asuncion": Color(0.64, 0.83, 0.55, 1.0),
    "ciudad_del_este": Color(0.78, 0.73, 0.33, 1.0),
    "minsk": Color(0.74, 0.46, 0.22, 1.0),
    "siberia": Color(0.80, 0.30, 0.30, 1.0),
    "texas": Color(0.62, 0.42, 0.78, 1.0),
}
const SpecialPropertyAccentColor: Color = Color(0.84, 0.66, 0.28, 1.0)
const SpecialPropertyBackgroundColor: Color = Color(0.97, 0.91, 0.80, 1.0)
const SpecialPropertyBorderColor: Color = Color(0.70, 0.48, 0.16, 0.72)

var view_model: Variant
var language: String = "en"


func configure(required_view_model: Variant, required_language: String) -> void:
    assert(required_view_model != null)
    view_model = required_view_model
    language = required_language


func build_panel_data() -> Dictionary:
    assert(view_model != null)

    var items: Array[Dictionary] = []
    var balance_micro: int = view_model.get_local_player_eva_balance_micro()
    var can_order_development: bool = view_model.has_action("request_order_development")
    var pending_order_count: int = view_model.get_local_player_development_order_count()
    var owned_terrain_space_ids: Array[String] = view_model.get_local_player_owned_terrain_space_ids()
    owned_terrain_space_ids.sort_custom(_sort_space_ids_by_board_index)
    var eligible_terrain_count: int = _eligible_terrain_count(owned_terrain_space_ids)
    for space_id: String in owned_terrain_space_ids:
        var space: Dictionary = view_model.get_space_definition_by_id(space_id)
        if space.is_empty():
            continue

        var development: Dictionary = view_model.get_terrain_development(space_id)
        var orders: Array[Dictionary] = view_model.get_development_orders_for_space(space_id)
        var delivered_level: int = int(development.get("level", 0))
        var ordered_count: int = orders.size()
        var pending_level: int = delivered_level + ordered_count
        var next_order_price: int = _portfolio_next_order_price(space, pending_level)
        var is_orderable: bool = (
            can_order_development
            and (ordered_count == 0 or eligible_terrain_count == 1)
            and pending_level < 5
            and balance_micro >= next_order_price
        )
        var item: Dictionary = {
            "space_id": space_id,
            "item_type": "terrain",
            "selectable": true,
            "title": _localized_label(space).to_upper(),
            "subtitle": _portfolio_development_subtitle(delivered_level, development),
            "order_status": _portfolio_order_status(orders),
            "level": delivered_level,
            "rent_micro": _effective_rent_for_space(space, view_model.local_player_id),
            "next_order": _portfolio_next_order_label(space, pending_level),
            "region_color": _accent_color_for_space(space),
            "primary_action": _portfolio_order_button_label(space, pending_level),
            "primary_action_enabled": is_orderable,
        }
        if not is_orderable and pending_level >= 5:
            item["primary_action"] = "MAXED"
        elif not is_orderable and next_order_price > balance_micro:
            item["primary_action"] = "NEED %s EVA" % EvaMoney.format_micro(next_order_price)
        elif not can_order_development:
            item["primary_action"] = "ORDER UNAVAILABLE"
        elif not is_orderable and ordered_count > 0:
            item["primary_action"] = "ORDER ALREADY PENDING"

        items.append(item)

    var owned_special_property_space_ids: Array[String] = view_model.get_local_player_owned_special_property_space_ids()
    owned_special_property_space_ids.sort_custom(_sort_space_ids_by_board_index)
    var added_special_property_separator: bool = false
    for space_id: String in owned_special_property_space_ids:
        var space: Dictionary = view_model.get_space_definition_by_id(space_id)
        if space.is_empty():
            continue

        if not added_special_property_separator and not owned_terrain_space_ids.is_empty():
            items.append({
                "item_type": "section_header",
                "title": "SPECIAL PROPERTIES",
                "selectable": false,
            })
            added_special_property_separator = true

        items.append({
            "space_id": space_id,
            "item_type": "special_property",
            "selectable": false,
            "title": _localized_label(space).to_upper(),
            "subtitle": "Special property",
            "order_status": _special_property_summary(space),
            "level_label": "OWNED",
            "rent_label": "No rent",
            "next_order": "SPECIAL",
            "region_color": SpecialPropertyAccentColor,
            "row_background_color": SpecialPropertyBackgroundColor,
            "row_border_color": SpecialPropertyBorderColor,
            "primary_action": "",
            "primary_action_enabled": false,
        })

    return {
        "balance_micro": balance_micro,
        "items": items,
        "order_available": can_order_development,
        "unavailable_hint": _unavailable_hint(
            pending_order_count,
            eligible_terrain_count,
            owned_terrain_space_ids.size()
        ),
    }


func _unavailable_hint(
    pending_order_count: int,
    eligible_terrain_count: int,
    owned_terrain_count: int
) -> String:
    if view_model.is_local_active_player():
        return "Development is available between turns."
    if pending_order_count >= 2:
        return "%d order%s pending · Delivered next turn." % [
            pending_order_count,
            "" if pending_order_count == 1 else "s",
        ]
    if pending_order_count == 1 and eligible_terrain_count > 0:
        return "1 order pending · Insufficient EVA for another."
    if pending_order_count == 1:
        return "1 order pending · Delivered next turn."
    if owned_terrain_count > 0 and eligible_terrain_count == 0:
        return "All owned terrain is fully developed."
    if eligible_terrain_count > 0:
        return "Insufficient EVA for development."
    return "No development orders available."


func _sort_space_ids_by_board_index(left_space_id: String, right_space_id: String) -> bool:
    var left_space: Dictionary = view_model.get_space_definition_by_id(left_space_id)
    var right_space: Dictionary = view_model.get_space_definition_by_id(right_space_id)
    return int(left_space.get("index", 0)) < int(right_space.get("index", 0))


func _eligible_terrain_count(owned_terrain_space_ids: Array[String]) -> int:
    var count: int = 0
    for space_id: String in owned_terrain_space_ids:
        var delivered_level: int = int(view_model.get_terrain_development(space_id).get("level", 0))
        var pending_count: int = view_model.get_development_orders_for_space(space_id).size()
        if delivered_level + pending_count < 5:
            count += 1
    return count


func _portfolio_development_subtitle(level: int, development: Dictionary) -> String:
    if level <= 0:
        return "No delivered development"

    var machine_lot_count: int = int(development.get("machine_lot_count", max(0, level - 1)))
    if level == 1:
        return "Container delivered"

    return "Container + %d machine lot%s" % [
        machine_lot_count,
        "" if machine_lot_count == 1 else "s"
    ]


func _portfolio_order_status(orders: Array[Dictionary]) -> String:
    if orders.is_empty():
        return "No orders in transit"

    var pending_container: bool = false
    var pending_lot_count: int = 0
    for order: Dictionary in orders:
        var development_kind: String = str(order.get("development_kind", ""))
        if development_kind == "container":
            pending_container = true
        elif development_kind == "machine_lot":
            pending_lot_count += 1

    var parts: Array[String] = []
    if pending_container:
        parts.append("container")
    if pending_lot_count > 0:
        parts.append("%d lot%s" % [
            pending_lot_count,
            "" if pending_lot_count == 1 else "s"
        ])
    if parts.is_empty():
        parts.append("%d order%s" % [
            orders.size(),
            "" if orders.size() == 1 else "s"
        ])

    return "In transit: %s" % " + ".join(parts)


func _portfolio_next_order_label(space: Dictionary, pending_level: int) -> String:
    if pending_level >= 5:
        return "Maxed"
    if pending_level <= 0:
        return "Next: container"

    return "Next: lot #%d" % pending_level


func _portfolio_order_button_label(space: Dictionary, pending_level: int) -> String:
    if pending_level <= 0:
        return "ORDER CONTAINER (%s EVA)" % EvaMoney.format_micro(EvaMoney.required_micro(space, "container_price_micro"))

    return "ORDER LOT #%d (%s EVA)" % [
        pending_level,
        EvaMoney.format_micro(EvaMoney.required_micro(space, "machine_lot_price_micro"))
    ]


func _portfolio_next_order_price(space: Dictionary, pending_level: int) -> int:
    if pending_level >= 5:
        return 9_223_372_036_854_775_807
    if pending_level <= 0:
        return EvaMoney.required_micro(space, "container_price_micro")

    return EvaMoney.required_micro(space, "machine_lot_price_micro")


func _rent_for_development_level(space: Dictionary, level: int) -> int:
    var table: Array = space.get("development_rent_table", [])
    for row_value: Variant in table:
        assert(row_value is Dictionary)
        var row: Dictionary = row_value as Dictionary
        if int(row.get("level", 0)) == level:
            return EvaMoney.required_micro(row, "rent_micro")

    return _base_rent_for_space(space)


func _effective_rent_for_space(space: Dictionary, owner_player_id: String) -> int:
    var space_id: String = str(space.get("space_id", ""))
    var delivered_level: int = int(view_model.get_terrain_development(space_id).get("level", 0))
    var base_rent_micro: int = _rent_for_development_level(space, delivered_level)
    var multiplier_tenths: int = 10 + _special_property_rent_bonus_tenths(owner_player_id)
    if _has_full_level_five_city_monopoly(str(space.get("group_id", "")), owner_player_id):
        multiplier_tenths *= 2
    return EvaMoney.multiply_ratio(base_rent_micro, multiplier_tenths, 10)


func _special_property_rent_bonus_tenths(owner_player_id: String) -> int:
    var bonus: int = 0
    var owns_substation_1: bool = _player_owns_special_property(owner_player_id, "substation_1")
    var owns_substation_2: bool = _player_owns_special_property(owner_player_id, "substation_2")
    if owns_substation_1 and owns_substation_2:
        bonus += 3
    elif owns_substation_1 or owns_substation_2:
        bonus += 1
    if _player_owns_special_property(owner_player_id, "private_workshop"):
        bonus += 1
    if _player_owns_special_property(owner_player_id, "cooling_plant"):
        bonus += 1

    return bonus


func _player_owns_special_property(owner_player_id: String, special_property_id: String) -> bool:
    if owner_player_id == "":
        return false

    var special_property_ownership: Array = view_model.snapshot.get("special_property_ownership", [])
    for ownership_value: Variant in special_property_ownership:
        assert(ownership_value is Dictionary)
        var ownership: Dictionary = ownership_value as Dictionary
        if str(ownership.get("owner_player_id", "")) != owner_player_id:
            continue

        var space: Dictionary = view_model.get_space_definition_by_id(str(ownership.get("space_id", "")))
        if str(space.get("special_property_id", "")) == special_property_id:
            return true

    return false


func _has_full_level_five_city_monopoly(group_id: String, owner_player_id: String) -> bool:
    if group_id == "" or owner_player_id == "":
        return false

    var city_terrain_count: int = 0
    var spaces: Array = view_model.definition.get("spaces", [])
    for space_value: Variant in spaces:
        assert(space_value is Dictionary)
        var space: Dictionary = space_value as Dictionary
        if str(space.get("kind", "")) != "terrain" or str(space.get("group_id", "")) != group_id:
            continue

        city_terrain_count += 1
        var space_id: String = str(space.get("space_id", ""))
        if view_model.get_owner_player_id_for_space(space_id) != owner_player_id:
            return false
        if int(view_model.get_terrain_development(space_id).get("level", 0)) != 5:
            return false

    return city_terrain_count == 4


func _base_rent_for_space(space: Dictionary) -> int:
    var table: Array = space.get("development_rent_table", [])
    for row_value: Variant in table:
        assert(row_value is Dictionary)
        var row: Dictionary = row_value as Dictionary
        if int(row.get("level", 0)) == 0:
            return EvaMoney.required_micro(row, "rent_micro")

    return 0


func _special_property_summary(space: Dictionary) -> String:
    var special_property_id: String = str(space.get("special_property_id", ""))
    var importer_summary: String = "Earns 10% equipment commission; both importers raise it to 20%"
    var summary_by_id: Dictionary[String, String] = {
        "importer_1": importer_summary,
        "importer_2": importer_summary,
        "substation_1": "Your terrains collect +10% rent",
        "substation_2": "Pairs with Substation 1 for +30% rent",
        "private_workshop": "Your terrains collect +10% rent",
        "cooling_plant": "Your terrains collect +10% rent",
    }
    return str(summary_by_id.get(special_property_id, "Special property effect"))


func _localized_label(space: Dictionary) -> String:
    var labels_value: Variant = space.get("labels", {})
    if labels_value is Dictionary:
        var labels: Dictionary = labels_value as Dictionary
        var localized_value: Variant = labels.get(language, labels.get("en", space.get("label", "")))
        return str(localized_value)

    return str(space.get("label", ""))


func _accent_color_for_space(space: Dictionary) -> Color:
    var group_id: String = str(space.get("group_id", ""))
    assert(TerrainAccentColors.has(group_id))
    return TerrainAccentColors[group_id]
