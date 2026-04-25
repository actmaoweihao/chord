"use client"

import { useState, useEffect } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Search, Play, Music, TrendingUp, Star, Users } from "lucide-react"
import { loadSongList } from "@/lib/songData"
import type { Song } from "@/app/page"



interface SongLibraryProps {
  onSongSelect: (song: Song) => void
}

export function SongLibrary({ onSongSelect }: SongLibraryProps) {
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedPlaylist, setSelectedPlaylist] = useState(0)
  const [songs, setSongs] = useState<Song[]>([])
  const [loading, setLoading] = useState(true)

  // 动态生成播放列表
  const PLAYLISTS = [
    { name: "全部歌曲", icon: Music, songs: songs },
    { name: "简单歌曲", icon: Star, songs: songs.filter((s) => s.difficulty === "easy") },
    { name: "中级歌曲", icon: TrendingUp, songs: songs.filter((s) => s.difficulty === "medium") },
    { name: "高难度", icon: Users, songs: songs.filter((s) => s.difficulty === "hard") },
  ]

  // 从JSON文件加载歌曲数据
  useEffect(() => {
    const loadSongs = async () => {
      try {
        const songList = await loadSongList()
        const convertedSongs: Song[] = songList.songs.map(item => ({
          id: item.id,
          title: item.title,
          artist: item.artist,
          bpm: item.bpm,
          key: "C", // 默认调式，实际会从详细JSON中获取
          chords: [], // 默认为空，实际会从详细JSON中获取
          duration: Math.floor(Math.random() * 120 + 180), // 临时估算时长
          difficulty: item.difficulty.includes("Lv.1") ? "easy" : item.difficulty.includes("Lv.2") ? "medium" : "hard" as "easy" | "medium" | "hard",
          coverImage: item.coverImage || "/placeholder.svg" // 使用歌单中的封面图片
        }))
        setSongs(convertedSongs)
      } catch (error) {
        console.error('加载歌曲列表失败:', error)
        // 使用后备数据
        setSongs([
          {
            id: "demo-song-1",
            title: "示例歌曲1",
            artist: "示例艺术家",
            bpm: 120,
            key: "C",
            chords: ["C", "G", "Am", "F"],
            duration: 180,
            difficulty: "easy",
            coverImage: "/placeholder.svg"
          }
        ])
      } finally {
        setLoading(false)
      }
    }
    loadSongs()
  }, [])

  const filteredSongs = PLAYLISTS[selectedPlaylist]?.songs.filter(
    (song) =>
      song.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      song.artist.toLowerCase().includes(searchQuery.toLowerCase()),
  ) || []

  const getDifficultyColor = (difficulty: string) => {
    switch (difficulty) {
      case "easy":
        return "bg-green-100 text-green-800"
      case "medium":
        return "bg-yellow-100 text-yellow-800"
      case "hard":
        return "bg-red-100 text-red-800"
      default:
        return "bg-gray-100 text-gray-800"
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-card to-background">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-background/80 backdrop-blur-md border-b">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-3xl font-bold bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
              音乐英雄
            </h1>
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="bg-accent/10 text-accent">
                Demo版本
              </Badge>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
            <Input
              placeholder="搜索歌曲或歌手..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 bg-card border-border"
            />
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-6">
        {/* Playlist Tabs */}
        {!loading && (
          <div className="flex gap-2 mb-6 overflow-x-auto pb-2">
            {PLAYLISTS.map((playlist, index) => {
              const Icon = playlist.icon
              return (
                <Button
                  key={index}
                  variant={selectedPlaylist === index ? "default" : "outline"}
                  onClick={() => setSelectedPlaylist(index)}
                  className={`flex items-center gap-2 whitespace-nowrap ${
                    selectedPlaylist === index
                      ? "bg-primary text-primary-foreground"
                      : "hover:bg-accent/10 hover:text-accent"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {playlist.name}
                  <Badge variant="secondary" className="ml-1">
                    {playlist.songs.length}
                  </Badge>
                </Button>
              )
            })}
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="text-center py-12">
            <Music className="h-12 w-12 text-muted-foreground mx-auto mb-4 animate-pulse" />
            <p className="text-muted-foreground">正在加载歌曲列表...</p>
          </div>
        )}

        {/* Song Grid */}
        {!loading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {filteredSongs.map((song) => (
            <Card
              key={song.id}
              className="group cursor-pointer transition-all duration-300 hover:scale-105 hover:shadow-xl border-border bg-card/50 backdrop-blur-sm"
              onClick={() => onSongSelect(song)}
            >
              <CardContent className="p-0">
                <div className="relative overflow-hidden rounded-t-lg">
                  <img
                    src={song.coverImage || "/placeholder.svg"}
                    alt={`${song.title} cover`}
                    className="w-full h-48 object-cover transition-transform duration-300 group-hover:scale-110"
                  />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center">
                    <Button size="lg" className="bg-primary hover:bg-primary/90">
                      <Play className="h-6 w-6 mr-2" />
                      开始演奏
                    </Button>
                  </div>
                  <Badge className={`absolute top-2 right-2 ${getDifficultyColor(song.difficulty)}`}>
                    {song.difficulty === "easy" ? "简单" : song.difficulty === "medium" ? "中等" : "困难"}
                  </Badge>
                </div>

                <div className="p-4">
                  <h3 className="font-semibold text-lg mb-1 text-balance group-hover:text-primary transition-colors">
                    {song.title}
                  </h3>
                  <p className="text-muted-foreground mb-3">{song.artist}</p>

                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <span>{song.bpm} BPM</span>
                    <span>{song.key} 调</span>
                    <span>
                      {Math.floor(song.duration / 60)}:{(song.duration % 60).toString().padStart(2, "0")}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1 mt-3">
                    {song.chords.slice(0, 4).map((chord, index) => (
                      <Badge key={index} variant="outline" className="text-xs">
                        {chord}
                      </Badge>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
          </div>
        )}

        {!loading && filteredSongs.length === 0 && (
          <div className="text-center py-12">
            <Music className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-muted-foreground">没有找到匹配的歌曲</p>
          </div>
        )}
      </div>
    </div>
  )
}
