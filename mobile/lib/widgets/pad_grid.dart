import 'package:flutter/material.dart';

class PadGrid extends StatefulWidget {
  const PadGrid({Key? key}) : super(key: key);

  @override
  _PadGridState createState() => _PadGridState();
}

class _PadGridState extends State<PadGrid> {
  final Set<int> _activePads = {};

  @override
  Widget build(BuildContext context) {
    return Column(
      children: List.generate(8, (row) {
        return Expanded(
          child: Row(
            children: List.generate(8, (col) {
              final index = row * 8 + col;
              final isPressed = _activePads.contains(index);
              final isRoot = (col + row) % 3 == 0; // Fake logic
              final defaultColor = isRoot ? const Color(0xFF3B82F6).withOpacity(0.5) : const Color(0xFFCFD8E3);
              final activeColor = isRoot ? const Color(0xFF60A5FA) : Colors.white;

              return Expanded(
                child: GestureDetector(
                  onPanDown: (_) => setState(() => _activePads.add(index)),
                  onPanEnd: (_) => setState(() => _activePads.remove(index)),
                  onPanCancel: () => setState(() => _activePads.remove(index)),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 50),
                    margin: EdgeInsets.only(
                      bottom: row < 7 ? 4 : 0,
                      right: col < 7 ? 4 : 0,
                    ),
                    decoration: BoxDecoration(
                      color: isPressed ? activeColor : defaultColor,
                      borderRadius: BorderRadius.circular(4),
                      boxShadow: isPressed
                          ? [
                              BoxShadow(
                                color: activeColor.withOpacity(0.8),
                                blurRadius: 10,
                                spreadRadius: 2,
                              )
                            ]
                          : [],
                    ),
                  ),
                ),
              );
            }),
          ),
        );
      }),
    );
  }
}
