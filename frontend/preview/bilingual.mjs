// A closed, reviewed glossary for the synthetic preview. It never sends text to a provider.
const en = new Map()
const zh = new Map()
const register = (english, chinese) => {
  en.set(chinese, english)
  zh.set(english, chinese)
}
for (const [english, chinese] of [
  ['Image filtering and edge detection', '图像滤波与边缘检测'],
  [
    'How can we remove image noise without losing object boundaries?',
    '如何保留物体轮廓，同时过滤图像里的噪声？',
  ],
  ['Training error and generalisation', '训练误差与泛化'],
  [
    'Why can validation performance fall as training performance improves?',
    '模型在训练集表现很好，为什么验证集成绩却下降了？',
  ],
  ['Cross-validation', '交叉验证'],
  ['Graph search and shortest paths', '图搜索与最短路径'],
  [
    'How can we find a path with the fewest edges in an unweighted graph?',
    '在无权图中，如何找到边数最少的一条路径？',
  ],
  ['Indexes and query plans', '索引与查询计划'],
  ['When will a database choose a sequential scan?', '数据库什么时候会选择顺序扫描？'],
  ['Index', '索引'],
  ['Applications and worked examples', '应用与例题'],
  ['Final review', '综合复习'],
  ['Practice tips', '练习要点'],
  ['Mixed problems and mistake review', '综合题与错题回顾'],
  ['Mock exam', '模拟考试'],
  ['Final past paper practice', '期末真题练习'],
  ['Key concepts', '核心概念'],
  ['Applications', '应用'],
  ['Quick quiz', '随堂练习'],
  ['Why apply Gaussian smoothing before edge detection?', '为什么要在边缘检测前先做高斯平滑？'],
  [
    'Differentiation amplifies noise. Smoothing the image with a Gaussian kernel before computing the intensity gradient reduces false edges.',
    '求导会放大噪声。先用高斯核平滑，再计算亮度梯度，可以减少假边缘。',
  ],
  ['Which filter works best on salt-and-pepper noise?', '哪种滤波器最适合去除椒盐噪声？'],
  ['Mean', '均值滤波'],
  ['Median', '中值滤波'],
  ['Sobel', 'Sobel 算子'],
  ['Laplacian', '拉普拉斯算子'],
  [
    'A median filter replaces the centre pixel with the neighbourhood median, so isolated extreme values have little effect.',
    '中值滤波用邻域中位数替换中心像素，对孤立的极端值不敏感。',
  ],
  ['What does the Sobel operator compute?', 'Sobel 算子计算的是什么？'],
  [
    'It approximates the first derivatives in the horizontal and vertical directions. The gradient magnitude measures edge strength.',
    '它近似计算图像在横、纵两个方向上的一阶偏导数。梯度幅值反映边缘强度。',
  ],
  [
    'Across a vertical edge, in which direction does intensity change most?',
    '灰度图像中，一条垂直边缘的灰度主要在哪个方向变化？',
  ],
  ['Horizontally', '水平方向'],
  ['Vertically', '垂直方向'],
  ['Equally in both directions', '两个方向相同'],
  ['It does not change', '没有变化'],
  [
    'Moving horizontally crosses the vertical edge, giving the largest intensity change.',
    '沿水平方向穿过垂直边缘时，灰度变化最大。',
  ],
  ['How is gradient direction related to edge orientation?', '边缘方向和梯度方向有什么关系？'],
  ['The gradient is perpendicular to the local edge tangent.', '梯度方向垂直于局部边缘的切线方向。'],
  [
    'Two convolution kernels estimate the local horizontal and vertical gradients.',
    '用一对卷积核估计局部的水平和垂直梯度。',
  ],

  ['What is a typical sign of overfitting?', '过拟合最常见的信号是什么？'],
  [
    'Training error falls while validation error rises. The model has started fitting noise in the training data.',
    '训练误差继续下降，验证误差反而上升。模型开始拟合训练数据中的噪声。',
  ],
  ['Which method helps estimate generalization performance?', '哪种方法有助于估计泛化性能？'],
  ['Training loss only', '只看训练损失'],
  ['Cross-validation', '交叉验证'],
  ['Larger batches', '增大批量'],
  ['Extra epochs', '增加训练轮次'],
  [
    'Cross-validation rotates the training and validation sets, reducing dependence on a single split.',
    '交叉验证轮换训练集和验证集，有助于减少单次数据划分造成的偏差。',
  ],
  ['How does L2 regularisation affect large weights?', 'L2 正则化如何影响大权重？'],
  [
    'The loss includes a penalty on the sum of squared weights, so larger weights incur a higher cost.',
    '损失函数增加权重平方和的惩罚项，较大的权重需要付出更高的代价。',
  ],
  ['Which dataset should you use to tune hyperparameters?', '应当使用哪一组数据调节超参数？'],
  ['Validation set', '验证集'],
  ['Test set', '测试集'],
  ['Unlabelled data', '未标注数据'],
  ['No data needed', '无须数据'],
  ['Reserve the test set for the final evaluation.', '测试集应留作最终评估。'],
  [
    'Repeat training and evaluation across different splits of the data.',
    '在不同的数据划分下重复训练与评估。',
  ],

  [
    'Why does breadth-first search find a shortest path in an unweighted graph?',
    '广度优先搜索为什么能找到无权图的最短路径？',
  ],
  [
    'The queue visits vertices in order of increasing distance from the source. The first path to each vertex uses the fewest edges.',
    '队列按起点的距离逐层访问顶点。一个顶点首次被发现时，路径包含的边数最少。',
  ],
  ['Which data structure supports breadth-first search?', '广度优先搜索通常使用哪种数据结构？'],
  ['Stack', '栈'],
  ['Queue', '队列'],
  ['Heap', '堆'],
  ['BST', '二叉搜索树'],
  [
    'A first-in, first-out queue ensures that vertices are visited level by level.',
    '先进先出的队列保证按层访问。',
  ],
  ['How can a graph traversal avoid getting stuck in cycles?', '如何防止图的搜索陷入环？'],
  ['Mark each vertex as discovered when you enqueue it.', '将顶点加入待访问的队列时，立刻标记它已被发现。'],
  ['What is the time complexity of BFS with an adjacency list?', '邻接表中 BFS 的时间复杂度是多少？'],
  ...['O(V+E)', 'O(VE)', 'O(1)', 'O(E²)'].map((t) => [t, t]),
  [
    'Each vertex is enqueued once, and each edge is examined a constant number of times.',
    '每个顶点入队一次，每条边被检查常数次。',
  ],
  [
    'Start at level zero and use a queue to expand undiscovered vertices one level at a time.',
    '以起点为第零层，用队列逐层扩展未访问的顶点。',
  ],

  ['How can an index speed up an exact lookup?', '索引为什么能加快精确查询？'],
  [
    'An index organises row locations by key, reducing the number of data pages needed to locate a row.',
    '索引按键组织记录的位置，减少定位目标行需要访问的数据页。',
  ],
  ['Which index supports ordered range scans?', '哪种索引支持有序范围扫描？'],
  ['Hash only', '仅哈希索引'],
  ['B+ tree', 'B+ 树'],
  ['Bitmap only', '仅位图索引'],
  ['None', '都不能'],
  [
    'B+ tree leaves are ordered by key, allowing sequential reads from the lower bound of a range.',
    'B+ 树的叶子按键值顺序组织，可以从范围下界开始顺序读取。',
  ],
  ['What is the cost of creating an index?', '创建索引有什么代价？'],
  [
    'It requires additional storage and maintenance on every insert, update or delete that affects the index.',
    '需要额外的存储空间，插入、更新和删除也要维护它。',
  ],
  ['Which property keeps a transaction all-or-nothing?', '哪种性质确保一个事务要么全部成功，要么全部撤销？'],
  ['Atomicity', '原子性'],
  ['Durability', '持久性'],
  ['Isolation', '隔离性'],
  ['Ordering', '有序性'],
  [
    'Atomicity ensures that all changes in a transaction are applied or rolled back together.',
    '原子性保证事务内的更改一起生效或一起撤销。',
  ],
  ['A data structure designed for frequently used query conditions.', '面向常用查询条件建立的数据结构。'],
])
  register(english, chinese)

export function translated(text, target) {
  const [source, to] = target === 'zh' ? [en, zh] : [zh, en]
  return to.get(text) ?? (source.has(text) ? text : undefined)
}
export function answer(en, zh) {
  if (!en || !zh) throw Error('Missing preview answer')
  return '【English】\n' + en + '\n\n【中文】\n' + zh
}
export function bilingual(text) {
  return answer(translated(text, 'en'), translated(text, 'zh'))
}
export function studyCard(item) {
  if (item.type === 'vocab')
    return { ...item, front: translated(item.front, 'en'), back: bilingual(item.back) }
  return {
    ...item,
    question: translated(item.question, 'en'),
    options: item.options.map((v) => translated(v, 'en')),
    explanation: bilingual(item.explanation),
  }
}
