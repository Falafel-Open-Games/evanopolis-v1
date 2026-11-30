# ---
# summary: Draws the six-seat jackpot selector used by the V1 roulette presentation.
# ---
class_name JackpotHexagon
extends Control

signal draw_finished(selected_player_index: int)

const PlayerColors: Array[Color] = [
    Color(0.909804, 0.282353, 0.333333, 1.0),
    Color(0.145098, 0.454902, 0.85098, 1.0),
    Color(0.133333, 0.596078, 0.356863, 1.0),
    Color(0.956863, 0.643137, 0.121569, 1.0),
    Color(0.584314, 0.360784, 0.823529, 1.0),
    Color(0.098039, 0.701961, 0.737255, 1.0),
]

var active_player_index: int = 0
var selected_segment_index: int = -1
var spinning: bool = false
var target_segment_index: int = 0
var completed_spin_steps: int = 0
var total_spin_steps: int = 0
var step_elapsed_seconds: float = 0.0


func _ready() -> void:
    custom_minimum_size = Vector2(286.0, 260.0)
    mouse_filter = Control.MOUSE_FILTER_IGNORE
    set_process(spinning)


func configure(
    required_active_player_index: int,
    required_selected_segment_index: int,
    required_spinning: bool,
    required_target_segment_index: int = 0
) -> void:
    assert(required_active_player_index >= 0 and required_active_player_index < PlayerColors.size())
    assert(required_selected_segment_index >= -1 and required_selected_segment_index < PlayerColors.size())
    assert(required_target_segment_index >= 0 and required_target_segment_index < PlayerColors.size())
    active_player_index = required_active_player_index
    selected_segment_index = required_selected_segment_index
    spinning = required_spinning
    target_segment_index = required_target_segment_index
    completed_spin_steps = 0
    total_spin_steps = 25 + target_segment_index
    step_elapsed_seconds = 0.0
    set_process(spinning)
    queue_redraw()


func _process(delta: float) -> void:
    step_elapsed_seconds += delta
    var progress: float = float(completed_spin_steps) / float(maxi(1, total_spin_steps - 1))
    var step_duration_seconds: float = lerpf(0.065, 0.52, pow(progress, 2.4))
    if step_elapsed_seconds < step_duration_seconds:
        return

    step_elapsed_seconds -= step_duration_seconds
    selected_segment_index = completed_spin_steps % PlayerColors.size()
    completed_spin_steps += 1
    queue_redraw()
    if completed_spin_steps >= total_spin_steps:
        assert(selected_segment_index == target_segment_index)
        spinning = false
        set_process(false)
        draw_finished.emit(selected_segment_index)


func _draw() -> void:
    var center: Vector2 = size * 0.5 + Vector2(0.0, 6.0)
    var radius: float = minf(size.x * 0.39, size.y * 0.43)
    var vertices: PackedVector2Array = PackedVector2Array()
    for vertex_index: int in range(6):
        var angle: float = deg_to_rad(-90.0 + 60.0 * float(vertex_index))
        vertices.append(center + Vector2(cos(angle), sin(angle)) * radius)

    for segment_index: int in range(6):
        var next_index: int = (segment_index + 1) % 6
        var segment_color: Color = PlayerColors[segment_index]
        if selected_segment_index == segment_index:
            segment_color = segment_color.lightened(0.22)
        elif selected_segment_index >= 0:
            segment_color = segment_color.darkened(0.18)
        draw_colored_polygon(
            PackedVector2Array([center, vertices[segment_index], vertices[next_index]]),
            segment_color
        )

    for vertex: Vector2 in vertices:
        draw_line(center, vertex, Color(0.08, 0.07, 0.055, 0.72), 2.0, true)

    for segment_index: int in range(6):
        if segment_index != active_player_index:
            continue
        var middle_angle: float = deg_to_rad(-60.0 + 60.0 * float(segment_index))
        var label_position: Vector2 = center + Vector2(cos(middle_angle), sin(middle_angle)) * radius * 0.58
        var label: String = "P%d" % (segment_index + 1)
        var label_size: Vector2 = ThemeDB.fallback_font.get_string_size(label, HORIZONTAL_ALIGNMENT_LEFT, -1.0, 16)
        draw_string(
            ThemeDB.fallback_font,
            label_position - Vector2(label_size.x * 0.5, -label_size.y * 0.34),
            label,
            HORIZONTAL_ALIGNMENT_LEFT,
            -1.0,
            16,
            Color(1.0, 1.0, 1.0, 0.96)
        )

    var center_player_index: int = selected_segment_index if selected_segment_index >= 0 else active_player_index
    var active_color: Color = PlayerColors[center_player_index]
    draw_circle(center, 34.0, Color(0.07, 0.065, 0.055, 0.96))
    draw_arc(center, 34.0, 0.0, TAU, 48, active_color, 5.0, true)

