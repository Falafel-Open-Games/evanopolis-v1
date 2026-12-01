# ---
# summary: Binds data and interactions for the editable property decision panel scene.
# ---
class_name PropertyDecisionPanel
extends PanelContainer

signal primary_action_pressed()
signal secondary_action_pressed()
signal details_toggled(expanded: bool)

const CollapsedWidth: float = 576.0
const ExpandedWidth: float = 820.0
const PanelHeight: float = 112.0
const EdgeMargin: float = 28.0
const DefaultPriceFontSize: int = 30

var expanded: bool = false
var details_available: bool = true
var region_color: Color = Color(0.66, 0.86, 0.56, 1.0)
var balance_text: String = ""
var turn_timer_text: String = ""

@onready var color_strip: ColorRect = %ColorStrip
@onready var title_label: Label = %TitleLabel
@onready var kind_label: Label = %KindLabel
@onready var status_dot: Sprite2D = %StatusDot
@onready var status_label: Label = %StatusLabel
@onready var balance_label: Label = %BalanceLabel
@onready var price_label: Label = %PriceLabel
@onready var primary_button: Button = %PrimaryButton
@onready var secondary_button: Button = %SecondaryButton
@onready var details_button: Button = %DetailsButton
@onready var details_panel: Control = %DetailsPanel
@onready var details_header: Control = $OuterMargin/DrawerRoot/DetailsPanel/DetailsHeader
@onready var details_text_header: Label = %DetailsTextHeader
@onready var drawer_divider: ColorRect = %DrawerDivider
@onready var level_labels: Array[Label] = [%L0, %L1, %L2, %L3, %L4, %L5]
@onready var build_labels: Array[Label] = [%L0Build, %L1Build, %L2Build, %L3Build, %L4Build, %L5Build]
@onready var rent_labels: Array[Label] = [%L0Rent, %L1Rent, %L2Rent, %L3Rent, %L4Rent, %L5Rent]
@onready var detail_rules: Array[ColorRect] = [
    $OuterMargin/DrawerRoot/DetailsPanel/DetailsRule0,
    $OuterMargin/DrawerRoot/DetailsPanel/DetailsRule1,
    $OuterMargin/DrawerRoot/DetailsPanel/DetailsRule2,
    $OuterMargin/DrawerRoot/DetailsPanel/DetailsRule3,
    $OuterMargin/DrawerRoot/DetailsPanel/DetailsRule4,
    $OuterMargin/DrawerRoot/DetailsPanel/DetailsRule5,
]
@onready var details_note: Label = %DetailsNote


func _ready() -> void:
    primary_button.pressed.connect(func() -> void:
        primary_action_pressed.emit()
    )
    secondary_button.pressed.connect(func() -> void:
        secondary_action_pressed.emit()
    )
    details_button.pressed.connect(_on_details_pressed)
    _apply_expanded_state()
    set_sample_asuncion()


func set_sample_asuncion() -> void:
    set_property_data({
        "title": "ASUNCIÓN",
        "kind": "Terrain",
        "status": "Available",
        "price": "2 EVA",
        "primary_action": "BUY FOR 2 EVA",
        "secondary_action": "PASS",
        "region_color": Color(0.64, 0.83, 0.55, 1.0),
        "development_rent_table": [
            {"level": 0, "build_label": "Empty", "rent_micro": 1_000_000},
            {"level": 1, "build_label": "Container", "rent_micro": 2_400_000},
            {"level": 2, "build_label": "1 lot / 50 rigs", "rent_micro": 3_500_000},
            {"level": 3, "build_label": "2 lots / 100 rigs", "rent_micro": 4_800_000},
            {"level": 4, "build_label": "3 lots / 150 rigs", "rent_micro": 6_300_000},
            {"level": 5, "build_label": "4 lots / 200 rigs", "rent_micro": 8_000_000},
        ],
        "details_note": "Container 2 EVA · each lot costs 1 EVA",
    })


func set_property_data(data: Dictionary) -> void:
    title_label.text = str(data.get("title", "PROPERTY"))
    kind_label.text = str(data.get("kind", "Terrain"))
    status_label.text = str(data.get("status", "Available"))
    balance_text = str(data.get("balance", ""))
    _refresh_balance_and_timer()
    price_label.text = str(data.get("price", "-"))
    price_label.add_theme_font_size_override(
        "font_size",
        int(data.get("price_font_size", DefaultPriceFontSize))
    )
    primary_button.text = str(data.get("primary_action", "BUY"))
    secondary_button.text = str(data.get("secondary_action", "PASS"))
    secondary_button.visible = bool(data.get("secondary_action_visible", true))
    region_color = data.get("region_color", region_color)
    color_strip.color = region_color
    status_dot.modulate = data.get("status_color", region_color.darkened(0.28))
    var details_mode: String = str(data.get("details_mode", "table"))
    _set_development_rent_table(data.get("development_rent_table", []), details_mode)
    details_text_header.text = str(data.get("details_title", "Rule"))
    details_note.text = str(data.get("details_note", ""))
    details_available = bool(data.get("details_visible", true))
    if not details_available:
        expanded = false
    _apply_expanded_state()


func set_turn_timer(seconds_remaining: int) -> void:
    assert(seconds_remaining >= 0)
    var minutes: int = floori(float(seconds_remaining) / 60.0)
    var seconds: int = seconds_remaining % 60
    turn_timer_text = "%02d:%02d" % [minutes, seconds]
    if seconds_remaining <= 10:
        balance_label.add_theme_color_override("font_color", Color(0.78, 0.12, 0.08, 1.0))
    elif seconds_remaining <= 20:
        balance_label.add_theme_color_override("font_color", Color(0.78, 0.43, 0.04, 1.0))
    else:
        balance_label.add_theme_color_override("font_color", Color(0.31, 0.29, 0.255, 0.82))
    _refresh_balance_and_timer()


func hide_turn_timer() -> void:
    turn_timer_text = ""
    balance_label.remove_theme_color_override("font_color")
    _refresh_balance_and_timer()


func _refresh_balance_and_timer() -> void:
    var parts: Array[String] = []
    if balance_text != "":
        parts.append(balance_text)
    if turn_timer_text != "":
        parts.append(turn_timer_text)
    balance_label.text = " · ".join(parts)
    balance_label.visible = balance_label.text != ""


func _set_development_rent_table(rows_value: Variant, details_mode: String) -> void:
    assert(rows_value is Array)
    var rows: Array = rows_value as Array
    assert(rows.size() <= level_labels.size())
    var is_text_mode: bool = details_mode == "text"
    details_header.visible = rows.size() > 0 and not is_text_mode
    details_text_header.visible = is_text_mode
    details_panel.custom_minimum_size.x = 294.0 if is_text_mode else 260.0
    details_note.add_theme_color_override(
        "font_color",
        Color(0.15, 0.14, 0.12, 0.96) if is_text_mode else Color(0.34, 0.32, 0.28, 0.78)
    )
    details_note.add_theme_font_size_override("font_size", 13 if is_text_mode else 12)
    details_note.custom_minimum_size.y = 76.0 if is_text_mode else 28.0
    var rent_fractional_width: int = 0
    for row_value: Variant in rows:
        assert(row_value is Dictionary)
        rent_fractional_width = maxi(
            rent_fractional_width,
            EvaMoney.fractional_digits(EvaMoney.required_micro(row_value as Dictionary, "rent_micro"))
        )
    for index: int in range(level_labels.size()):
        var has_row: bool = index < rows.size()
        level_labels[index].get_parent().visible = has_row
        detail_rules[index].visible = has_row and not is_text_mode
        if not has_row:
            continue

        var row_value: Variant = rows[index]
        assert(row_value is Dictionary)
        var row: Dictionary = row_value as Dictionary
        level_labels[index].text = str(row.get("level", index))
        build_labels[index].text = str(row.get("build_label", ""))
        rent_labels[index].text = EvaMoney.format_micro_padded(
            EvaMoney.required_micro(row, "rent_micro"),
            rent_fractional_width
        )


func _on_details_pressed() -> void:
    expanded = not expanded
    _apply_expanded_state()
    details_toggled.emit(expanded)


func _apply_expanded_state() -> void:
    details_button.visible = details_available
    details_panel.visible = expanded and details_available
    drawer_divider.visible = expanded and details_available
    custom_minimum_size = Vector2(
        ExpandedWidth if expanded else CollapsedWidth,
        PanelHeight
    )
    offset_left = -custom_minimum_size.x - EdgeMargin
    offset_top = -custom_minimum_size.y - EdgeMargin
    details_button.text = "-" if expanded else "+"
